# Tasks MongoDB Adapter — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-11
- **Estado:** ✅ F1–F6 completadas (conexión; acceso directo; opciones de documento; collation/compatibilidad; conformance con decisiones R3.10–R3.14; corrida live en verde 2026-12-11 con fixes de validators/identidad — ver Fase 6).

## Fase 1 — Conexión (R1)

- [x] `uri` → `url` (alias deprecado con warn único), validación de URL (scheme `mongodb://`/`mongodb+srv://` + URL parseable, error explícito nombrando R1.1) y `connectOptions` del driver (`MongoClientOptions` passthrough) — `packages/db/src/mongo.ts`; sin `url`/`uri`/`client` el adapter no se construye (default silencioso eliminado).
- [x] Mantener `client`/`dbName` documentados como extras para tests — JSDoc en `MongoAdapterOptions`; el cliente inyectado esquiva la validación.
- [x] Tests unitarios de opciones y errores de conexión — `packages/db/tests/mongo-connection.test.ts` (7); import canónico `@flexicms/db/mongo` fijado en la spec y template a subpaths.

## Fase 2 — Acceso directo (R2)

- [x] Registro de handles por slug; exponer `flexicms.db.collections[slug]`, `.globals`, `.versions[slug]` nativas — contrato `registerDirectAccessNames` + atributos `collections`/`globals`/`versions` (`packages/db/src/types.ts`), proxies sobre el registro en `mongoAdapter` y `flexicms.db` en la interface `FlexiCms` (`packages/core/src/local-api/types.ts` + `instance.ts`).
- [x] Documentar la responsabilidad del consumidor (sin casting/validación ni access control) — JSDoc en el contrato y en `MongoAdapter`/`MongoDirectAccess` (`packages/db/src/mongo.ts`).
- [x] Tests de nombres de colección/sufijos de versiones y acceso directo con el driver — `packages/db/tests/mongo-direct-access.test.ts` (6), `test/core/unit/direct-access-registration.unit.spec.ts` (3) y `test/mongodb-adapter/direct-access.int.spec.ts` (live condicional `MONGO_URI`, `pnpm test:mongodb-adapter`).

## Fase 3 — Opciones de documento (R3.5–R3.9)

- [x] `allowAdditionalKeys` (default `false`, strip en lectura de claves fuera de schema; stores de versions y escrituras directas intactos) — `packages/db/src/mongo.ts` (registro de claves en el capture + `readDoc`); test explícito de strip y de conservación.
- [x] `allowIDOnCreate` — opción en `MongoAdapterOptions` propagada como atributo del contrato `DatabaseAdapter.allowIDOnCreate` (junto a `postgresAdapter`, spec `../postgres-adapter/` R10); la Local API respeta el `id` de `data` en create. Tests: `packages/db/tests/allow-id-on-create.test.ts` + `test/local-api/allow-id-on-create.int.spec.ts`.
- [x] `disableFallbackSort` (tiebreaker `id: 1` por defecto, deshabilitable), `useBigIntForNumberIDs` (int64 `Long` exacto + BigInt en lectura no segura), `useAlternativeDropDatabase` (método opcional `DatabaseAdapter.dropDatabase` + capacidad en el resolvedor) — `packages/db/src/mongo.ts` + `packages/db/src/types.ts`/`capabilities.ts`.
- [x] `bulkOperationsSingleTransaction` — atributo del contrato consultado por los bulk update/delete de la Local API: ventana transaccional por fila, con limpieza del `transactionID` entre filas (`packages/core/src/local-api/operations.ts`).
- [x] Tests por opción: `packages/db/tests/mongo-document-options.test.ts` (15), `test/core/unit/bulk-single-transaction.unit.spec.ts` (4) y `test/mongodb-adapter/document-options.int.spec.ts` (live condicional `MONGO_URI`, `pnpm test:mongodb-adapter`).

## Fase 4 — Collation y compatibilidad (R3.4, R4)

- [x] `collation` con threading del locale de petición — opción `collation` (sin `locale`) en `MongoAdapterOptions`; el locale viaja por `ListOptions.locale` (contrato), fijado por `find` desde el locale activo con `localization`; `list` aplica `{ locale: locale ?? 'en', ...collation }` y los orderable rank conservan `simple`.
- [x] `compatibilityOptions` para DocumentDB/Cosmos/Firestore — exportadas desde `@flexicms/db/mongo` (`cosmosdb`/`documentdb`/`firestore`), adaptadas de Payload (omisiones sin sujeto documentadas) con limitaciones en JSDoc. Decisión R3.10/R3.11: diferidas con justificación en `plan.md`.
- [x] Tests de collation (sort con acentos/idiomas) — `packages/db/tests/mongo-collation-compatibility.test.ts` (9), `test/core/unit/collation-locale-threading.unit.spec.ts` (3) y `test/mongodb-adapter/collation-compatibility.int.spec.ts` (live condicional `MONGO_URI`: sort 'es' con `Ábaco < apple < Árbol < zebra` + smoke de preset).

## Fase 5 — Conformance y cierre

- [x] Suite de conformance común con Postgres: where-operators, geo, `distinct`, versiones — `runDatabaseConformance` (`@flexicms/db/conformance`, spec `../adapter-interface/` R4/F3): `packages/db/src/conformance.ts` + consumidor `test/db-conformance/database-conformance.int.spec.ts` (`pnpm test:db-conformance`) — memory 17/17 en verde; Postgres/Mongo saltan sin `DATABASE_URL`/`MONGO_URI` (corrida live pendiente de env, paridad `transactions` F4).
- [x] Decisión explícita de R3.10–R3.14: R3.10/R3.11 diferidas en F4 (justificación en `plan.md`); R3.12/R3.13 diferidas hasta que los joins `$lookup` lleguen al adapter (el core resuelve joins con queries múltiples — equivalente de facto a `useJoinAggregations: false`); R3.14 **n/a** — FlexiCMS no hint-ea `id` en counts, no existe la optimización a deshabilitar.
- [x] Marcar el DoD de `spec.md` según evidencia y actualizar `plan.md`, `tasks.md` y `specs/README.md` en el mismo commit.

## Fase 6 — Corrida live y fixes (2026-12-11)

- [x] Live de la conformance: memory 17/17 + Postgres 18/18 + Mongo 18/18 (`pnpm test:db-conformance`, `DATABASE_URL` + `MONGO_URI` replica set rs0); `pnpm test:mongodb-adapter` 7/7, `pnpm test:transactions` 5/5, `pnpm test:migrations` 7/7.
- [x] Validators BSON numéricos (`number` simple/hasMany + coordenadas GeoJSON aceptan int32/long/decimal) y limpieza de `undefined` en `create`/`update` (el driver lo serializa como BSON null) — `packages/db/src/mongo.ts`.
- [x] `id` generada en `create` sin id (parity Postgres R2.2; consumida por migraciones/acceso directo) y validator `id` feature-aware con `useBigIntForNumberIDs` (R3.9) — `packages/db/src/mongo.ts`.
- [x] Proxy de acceso directo tolerante a `toJSON` (`packages/db/src/mongo.ts`) y fingerprint de instancia sin serializar el adapter (`packages/core/src/local-api/instance.ts`) — `createFlexicms` rompía al stringify la config.
- [x] Carga del `.env` del workspace en el setup de vitest (`process.loadEnvFile`, `test/vitest.setup.ts`) — las suites condicionales corren live sin exportar env a mano; sin `.env` siguen en skip (paridad CI).
- [x] Regresión: `pnpm --filter @flexicms/db test` 136/136, typecheck db/core en verde, unit del test-suite 152/152.
