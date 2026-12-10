# Plan MongoDB Adapter — FlexiCMS

Análisis de brechas frente al contrato de `spec.md` y enfoque propuesto.

- **Última actualización:** 2026-12-10
- **Estado:** 📐 Propuesta. Base funcional operativa; opciones y acceso directo sin cubrir (excepciones: `migrationDir` y `allowIDOnCreate` ya implementados).

## Estado actual (brechas)

- `packages/db/src/mongo.ts` implementa la interface `DatabaseAdapter` completa: where-operators (incluido `like`/`contains` por regex), geo nativo `2dsphere` sobre storage GeoJSON, `distinct` en memoria con orden/limit, `ensureVersionStore` con índices, `nativeGeo: true` y `$jsonSchema` validators en `ensureIndexes`.
- `MongoAdapterOptions` solo expone `uri`/`dbName`/`client` — la doc define 17 opciones (R3): ninguna implementada salvo conexión.
- No existe exposición de colecciones nativas (`flexicms.db.collections`, `.globals`, `.versions`).
- ~~Sin `transactionOptions` ni replica set (ver `../transactions/`): el adapter no implementa `transaction`.~~ Cerrado por `../transactions/` F3 (2026-12-10): `transactionOptions` (objeto de sesión o `false`) en `MongoAdapterOptions`, sesiones con probe memoizada de topology, modo degradado advertido sin replica set y acceso directo por ID (`beginTransaction`/`commitTransaction`/`rollbackTransaction`/`transactionAdapter` + callback reimplementado sobre el registro).
- Sin `collation`, `allowAdditionalKeys` (las claves adicionales ya se conservan hoy — decidir default), `compatibilityOptions`. ~~`allowIDOnCreate`~~ implementado junto a `postgresAdapter` (R10) y ~~`migrationDir`~~ cableado en migrations F1.
- Los joins/lookups no existen en Mongo en FlexiCMS: `useJoinAggregations`/`usePipelineInSortLookup`/`disableIndexHints` no tienen sujeto aún.

## Enfoque propuesto

1. **Fase 1 — Nombres y conexión:** `uri` → `url` con compatibilidad; validación de URL; `connectOptions`; mantener `client`/`dbName` (extras propios documentados).
2. **Fase 2 — Acceso directo (R2):** registro de handles por slug en el adapter; `flexicms.db.collections[slug]`, `.globals`, `.versions[slug]` devolviendo `Collection` nativas; documentar la responsabilidad del consumidor (sin casting ni access).
3. **Fase 3 — Opciones de documento (R3):** `allowAdditionalKeys` (default `false`: strip de claves fuera de schema, conservando el comportamiento actual como opt-in inverso), `allowIDOnCreate`, `disableFallbackSort`, `useBigIntForNumberIDs`, `useAlternativeDropDatabase`, `bulkOperationsSingleTransaction`.
4. **Fase 4 — Collation y compatibilidad:** `collation` con threading del locale (depende de `../../configuration/localization/` para el locale de petición); `compatibilityOptions` (DocumentDB/Cosmos/Firestore).
5. **Fase 5 — Conformance y cierre:** suite de conformance común con Postgres (patrón de `uploads:conformance`); `MONGO_URI` condicional; decidir explícitamente R3.10–R3.14.

## Decisiones y riesgos

- Driver nativo permanente: no se plantea Mongoose (desviación principal, documentada en `spec.md`).
- `url` alineado con la doc; `uri` se mantiene como alias deprecado para no romper configs existentes.
- `allowAdditionalKeys` invierte la garantía de datos limpios: default conservador (`false`) y test explícito de strip.
- R3.12–R3.14 se cierran con decisión explícita (implementar/diferir/n-a) en este plan al llegar a Fase 5; no quedan en silencio.
- El conformance con Postgres protege la paridad de comportamiento de la interface (`../adapter-interface/`).
