# Plan Interface de Adapter — FlexiCMS

Análisis de brechas frente al contrato de `spec.md` y enfoque propuesto.

- **Última actualización:** 2026-12-11
- **Estado:** ⚠️ Fases 1–3 completadas (contrato formal + resolvedor/validación + suite de conformance exportada con corrida Memory en verde y **Postgres/Mongo live en verde 2026-12-11** — memory 17/17, postgres 18/18, mongodb 18/18; ids portables por run + hook `newId`, fixes en `../mongodb-adapter/` F6); F4 docs pendiente (cierre del bloque).

## Estado actual (brechas)

- `DatabaseAdapter` (`packages/db/src/types.ts`, 27 métodos/flags) funciona de facto como interface compartida: Postgres y Mongo la implementan completa; el core solo depende de ella.
- ~~Sin documentación de contrato: JSDoc parcial (algunos métodos sí: `distinct`, `migrateTimestamps`, `ensureVersionStore`, `nativeGeo`); obligatorios vs opcionales no están declarados formalmente fuera del código.~~ Cerrado en Fase 1.
- ~~No hay validación de adapter en inicialización ni reporte de capacidades; el core chequea `typeof adapter.transaction === 'function'` de forma dispersa.~~ Cerrado en Fase 2.
- No existe suite de conformance genérica: las verificaciones Mongo/Postgres están repartidas en suites por feature (`test:versions:adapter`, geo, etc.). — F3, emparejada con `mongodb-adapter` F5.
- Atributo añadido por `../migrations/` F4 (2026-12-10): `DatabaseAdapter.prodMigrations` (patrón R1.3, junto a `migrationDir`; también en `OptionalAdapterMember`) — lo fijan ambas factorías desde sus opciones y lo consulta la inicialización. No cierra ninguna fase de esta spec; se consolidará en F4 (docs/referencias).
- **Métodos añadidos por `../transactions/` F1 (2026-12-10):** `beginTransaction`/`commitTransaction`/`rollbackTransaction` + `transactionAdapter` en `OptionalAdapterMethod` con JSDoc R3 (la "segunda pasada" prevista se hizo ahí) y capacidad `transactionIDs` en el resolvedor. Los aserciones de contrato (`adapter-contract.test.ts`) cubren las cuatro firmas. Se consolidará en F4 (docs/referencias).
- **Miembros añadidos por `../mongodb-adapter/` F2 (2026-12-10):** método opcional `registerDirectAccessNames` + atributos `collections`/`globals`/`versions` (handles nativos por slug, tipados `object` en el contrato y estrechados por el adapter concreto — p.ej. `MongoAdapter` en `@flexicms/db/mongo`) en las unions, con aserciones `Equal` en `adapter-contract.test.ts`. No añade capacidad al resolvedor (el core lo consume con `?.`). Tocó también la interface `FlexiCms` (local-api types): propiedad `db: DatabaseAdapter` (parity `payload.db`). Se consolidará en F4 (docs/referencias).
- **Miembros añadidos por `../mongodb-adapter/` F3 (2026-12-10):** método opcional `dropDatabase` (R3.8, parity `payload.db.dropDatabase()`, sujeto de tests) + atributo `bulkOperationsSingleTransaction` (R3.2, consultado por los bulk de la Local API) en las unions y aserciones `Equal` de `adapter-contract.test.ts`; capacidad `dropDatabase` en el resolvedor (fuera del reporte de inicialización — sujeto de tests, no degradación). Solo `mongoAdapter` los fija/implementa; Postgres queda con degradación explícita documentada en el plan de mongodb-adapter. Se consolidará en F4 (docs/referencias).
- **Cambio de tipo añadido por `../mongodb-adapter/` F4 (2026-12-11):** `ListOptions.locale` (campo opcional del contrato) — el core lo fija desde el locale activo de la operación y `mongoAdapter` lo usa como locale de collation (R3.4); los adapters sin collation lo ignoran (compatible hacia atrás). Se consolidará en F4 (docs/referencias).
- `docs/database/overview.mdx` (nueva) describe el concepto Payload; esta spec lo materializa como contrato propio.

## Enfoque propuesto

1. **Fase 1 — Contrato formal:** JSDoc completa de `DatabaseAdapter` alineada con R1/R2; separación explícita obligatorios/opcionales (tipo `DatabaseAdapter` con métodos opcionales y tipo helper `RequiredAdapter` si procede).
2. **Fase 2 — Registro y validación:** validar la factoría en `defineConfig()`; centralizar los chequeos de capacidad dispersos (typeof) en un único resolvedor de capacidades consultado por el core.
3. **Fase 3 — Conformance:** extraer la suite de conformance (R4.1) desde las verificaciones existentes por feature; exportarla para adapters custom; CI Postgres + Mongo condicional.
4. **Fase 4 — Docs:** ejemplo mínimo de adapter custom en la documentación del paquete; referencias cruzadas desde las otras specs de `database/`.

## Fases 1–2 (2026-11-26) — implementado y decisiones

- **Contrato:** `packages/db/src/types.ts` con JSDoc por método (marcados `R1.1`/`R1.2`/`R1.3`) y garantías R2 en la interface; unions `RequiredAdapterMethod`/`OptionalAdapterMethod`/`OptionalAdapterMember`. **Sin helper `RequiredAdapter`**: ningún consumidor requiere la variante completa (Postgres no declara `nativeGeo` y `Required<DatabaseAdapter>` lo forzaría); la declaración explícita vive en las unions + `REQUIRED_ADAPTER_METHODS`.
- **Resolvedor:** `packages/db/src/capabilities.ts` (`adapterCapabilities`, WeakMap — una resolución por instancia; `missingAdapterMethods`; `reportAdapterCapabilities`, WeakSet — un log por instancia). Exportado como `@flexicms/db/capabilities` para que el core no arrastre `postgres.ts`/`mongo.ts` (drizzle/mongodb) al importar el resolvedor.
- **Validación:** `defineConfig()` (`packages/core/src/flexi/index.ts`) falla con error explícito tras componer plugins (un plugin puede sustituir el db). **No** se añade a `validateConfig()` de config-helpers: ~15 suites de config puro usan `db: {}` deliberadamente y la spec solo exige validación en `defineConfig`; los configs inyectados con `setFlexicmsConfig` siguen validándose al tocar la BD en `ensureSchema`.
- **Reporte R3.3:** en `ensureSchema` (`packages/core/src/collections.ts`), informativo (`console.info`) y una vez por instancia. `nativeGeo` queda fuera del reporte: es una estrategia válida (R1.3), no una degradación.
- **Gates de capacidad:** el core consulta `adapterCapabilities`; las llamadas a los opcionales usan `!` (el gate inmediatamente anterior lo garantiza). `versionsTableName` (`packages/core/src/versions/store.ts`) pasa a ser la única fuente de naming de stores (elimina el fallback duplicado de `collections.ts`).
- **Fix colateral (preexistente):** `packages/plugin-stripe/src/plugin.test.ts` importaba `../../../flexicms.config` — la config raíz ya no existe (se movió a `templates/basic`), así que el suite entero de plugin-stripe estaba muerto (12+8 tests). Eliminado el import y el bloque muerto que lo usaba; revivido con stub conforme. Los 4 helpers de tests que llamaban `defineConfig` con `db: {}` (core plugins, stripe ×2, messages) llevan ahora un stub conforme mínimo.
- **Preexistentes verificados contra HEAD (stash):** `pnpm typecheck` raíz tiene 11 errores ajenos a esta spec (10 × `packages/create-flexicms-app/dist/**` con `label`→`labels` stale, 1 × aridad en `test/astro/config-hot-reload.spec.ts`); el fallo live de geo `within` Polygon también existe en HEAD.

## Fase 3 (2026-12-11) — implementado y decisiones

- **Suite reutilizable, no extracción literal:** las verificaciones por feature existentes (versions-adapter, geo, where-operators) quedan como están — la suite nueva (`packages/db/src/conformance.ts`, `runDatabaseConformance`) ejercita el **contrato adapter-level** de punta a punta con tablas desechables por run (prefijo único), patrón de `test/__helpers/upload-conformance.ts` (aserción por adapter con `passed/failed/failures/notes`, no contador). Sin duplicar las suites por feature: estas prueban la Local API completa; la conformance prueba las garantías R2 del contrato.
- **Cobertura R4.1:** ciclo de esquema idempotente, CRUD con identidad/timestamps (R2.2), where-operators completos + and/or anidados (R2.1), sort/limit/offset, select (R2.5), distinct, geo según `nativeGeo` (near/within/intersects sobre GeoJSON) o `geoCandidates` (bbox), versions (naming por scope + envelope, R2.4), transacciones (callback + ventana por ID) y `dropTable` de limpieza. Opcionales ausentes y transacciones degradadas se reportan como **notas**, no fallos (R1.2/transactions R1.2).
- **`all` conforme por rechazo:** el check acepta el resultado correcto **o** el error explícito del adapter (where-operators R15: solo Mongo) — el rechazo documentado es conformidad, no fallo.
- **Export:** subpath `@flexicms/db/conformance` — un adapter custom (MySQL, SQLite…) puede auto-verificarse contra su motor sin depender de vitest (usa `node:assert`, devuelve el resultado estructurado).
- **`MemoryDatabase` conforme:** el fake era laxo (ignoraba `greater_than`/`less_than`/`like`/`contains`/`all`); ahora filtra como un adapter R2.1 — la corrida memory es la evidencia siempre-verde sin entorno (17 checks), y la regresión completa (unit 152 + int 204 + db 136) confirma que ningún spec dependía del comportamiento laxo.
- **Consumidor:** `test/db-conformance/database-conformance.int.spec.ts` (`pnpm test:db-conformance`) — memory siempre; Postgres con `DATABASE_URL`; Mongo con `MONGO_URI` (base desechable + `dropDatabase` al cerrar). **Corrida live 2026-12-11: memory 17/17, Postgres 18/18, Mongo 18/18.** La pasada live enderezó la suite (ids UUID por run — los hardcodeados no pasan columnas `uuid` de Postgres; hook `newId` en el fixture; geo `intersects` con Polygon que contiene los puntos) y expuso los fixes del adapter Mongo documentados en `../mongodb-adapter/` F6.
- **Referencia cruzada:** `../mongodb-adapter/` F5 cierra su conformance con esta misma suite (su DoD apunta aquí).

## Fase 4 — Docs, pendiente (cierre del bloque)

Ejemplo mínimo de adapter custom (R4.3), referencias cruzadas desde las specs del bloque y consolidación de los miembros añadidos fuera de fase (migrations F4, transactions F1, mongodb-adapter F2–F4 — anotados arriba en "Estado actual").

## Decisiones y riesgos

- Spec nativa: no hay paridad literal con Payload (su overview no define contrato público); la interface actual de FlexiCMS ES el contrato y solo se formaliza.
- No se rompe compatibilidad: los métodos opcionales siguen opcionales; los dos adapters existentes deben seguir conformes sin cambios de firma.
- La suite de conformance se alimenta de tests ya existentes: evitar duplicación extrayendo, no reescribiendo.
- Riesgo de explosión de surface pública: cualquier método nuevo que el core necesite debe entrar por esta spec (o por una feature spec que la referencie), no por añadidos ad-hoc silenciosos.
- Los tres métodos ID de `transactions` F1 (`beginTransaction`/`commit`/`rollback`) aún NO están en el contrato R1.2: entrarán cuando `transactions` se implemente, con segunda pasada de JSDoc prevista en su Fase 4.
