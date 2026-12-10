# Spec MongoDB Adapter — FlexiCMS

- **Referencia:** `specs/README.md`; documentación de referencia `docs/database/mongodb.mdx` (Payload como inspiración; su contrato se adopta con la desviación principal de esta spec: **driver nativo, no Mongoose**).
- **Ámbito:** opciones del adaptador MongoDB de FlexiCMS (`mongoAdapter`), acceso directo a las colecciones nativas y conformance con las capacidades comunes del adapter Postgres.
- **Última actualización:** 2026-11-25
- **Estado:** 📐 Propuesta. Base funcional existente (`packages/db/src/mongo.ts`: where-operators, geo nativo `2dsphere`, `distinct`, versiones, índices con `$jsonSchema`) pero con opciones mínimas (`uri`/`dbName`/`client`) frente a las 17 de la doc.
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
import { mongoAdapter } from 'flexicms/db/mongo'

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
- **R3.2 `bulkOperationsSingleTransaction`** — `true` procesa bulk updates/deletes documento a documento en transacciones separadas (DocumentDB/Cosmos con límites); default `false`.
- **R3.3 `migrationDir`** — directorio de migraciones (ver `../migrations/` R1.3).
- **R3.4 `collation`** — comparación de strings por idioma (Mongo 3.4+); el locale se inyecta automáticamente desde el locale de la petición cuando está habilitada la localización (`../../configuration/localization/`); default locale `en`; ejemplo `{ strength: 3 }`. Advertencia documentada: afecta a orden/sort.
- **R3.5 `allowAdditionalKeys`** — por defecto el adapter elimina las claves que no existen en el schema de FlexiCMS; `true` las conserva (documentado: el access control de FlexiCMS no aplica a esos datos).
- **R3.6 `allowIDOnCreate`** — `true` usa el `id` recibido en `data` en create sin campo ID custom. Implementado (2026-12-10): opción en `MongoAdapterOptions` propagada como atributo del contrato `DatabaseAdapter.allowIDOnCreate` (patrón R1.3, junto a `postgresAdapter`); la Local API la consulta en create. Tests: `packages/db/tests/allow-id-on-create.test.ts` + `test/local-api/allow-id-on-create.int.spec.ts`.
- **R3.7 `disableFallbackSort`** — `true` deshabilita el sort de fallback al ordenar por campos no únicos (orden consistente vs performance).
- **R3.8 `useAlternativeDropDatabase`** — `true` implementa drop como `deleteMany({})` sobre cada colección en vez de `dropDatabase` nativo (uso en tests).
- **R3.9 `useBigIntForNumberIDs`** — `true` usa `BigInt` para IDs custom de tipo `number` (DBs sin `double`/`int32` para IDs).

Adaptadas (equivalente nativo, no literal):

- **R3.10 `collectionsSchemaOptions`** — configuración de los validadores `$jsonSchema` e índices que el adapter crea por colección.
- **R3.11 `autoPluralization`** — política de nombres de colección (singular → plural) para slugs singulares.

A decidir por fase (dependen de cómo FlexiCMS resuelve joins/lookups; hoy no existen en Mongo):

- **R3.12 `useJoinAggregations`** (default `true` en Payload) y **R3.13 `usePipelineInSortLookup`** (default `true`) — se contratan si/no cuando los joins con `$lookup` lleguen a Mongo.
- **R3.14 `disableIndexHints`** — hoy el adapter Mongo no hint-ea `id` en counts; se contrata al optimizar paginación (n/a de momento).

### R4 — Otras implementaciones de MongoDB

- **R4.1** `compatibilityOptions` exportadas con presets recomendados para DocumentDB, Azure Cosmos DB y Firestore (compatibilidad Mongo), con sus limitaciones documentadas (Cosmos: sin transacciones multi-colección; requiere `indexSortableFields`).

## Definition of Done

- [ ] `url` (alineado desde `uri`), `connectOptions`, `client`/`dbName` para tests y validación de conexión.
- [ ] `flexicms.db.collections[slug]` / `.globals` / `.versions[slug]` exponiendo colecciones nativas (R2) con tests de nombres y acceso directo.
- [ ] `transactionOptions` con replica set y `false` (junto a `../transactions/`).
- [ ] `collation` con threading del locale de petición; `allowAdditionalKeys`, `allowIDOnCreate`, `disableFallbackSort`, `useAlternativeDropDatabase`, `useBigIntForNumberIDs`, `bulkOperationsSingleTransaction`, `migrationDir` operativos con tests.
- [ ] `collectionsSchemaOptions` adaptada a `$jsonSchema`/índices y `autoPluralization` como política de nombres (o diferidas con decisión explícita en `plan.md`).
- [ ] `compatibilityOptions` para DocumentDB/Cosmos/Firestore (R4).
- [ ] `useJoinAggregations`, `usePipelineInSortLookup`, `disableIndexHints` resueltos: implementados, diferidos con justificación o n/a documentado.
- [ ] Conformance con la suite común de adapters (where-operators, geo, `distinct`, versiones) en verde con `MONGO_URI`.
