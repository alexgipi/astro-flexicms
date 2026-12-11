# Tasks Interface de Adapter — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-11
- **Estado:** ⚠️ Fases 1–3 completadas (contrato formal + resolvedor/validación + suite de conformance exportada `@flexicms/db/conformance` con Memory/Postgres/Mongo — **corrida live en verde 2026-12-11**: memory 17/17, Postgres 18/18, Mongo 18/18; ids portables por run + hook `newId`, fixes documentados en `../mongodb-adapter/` F6); F4 docs pendiente (cierre del bloque).

## Fase 1 — Contrato formal (R1, R2)

- [x] JSDoc completa de `DatabaseAdapter` alineada con R1 (obligatorios/opcionales/flags) y R2 (garantías) — `packages/db/src/types.ts`; firmas verificadas por las aserciones de tipo de `packages/db/tests/adapter-contract.test.ts`.
- [x] Declarar explícitamente obligatorios vs opcionales en el tipo — unions `RequiredAdapterMethod`/`OptionalAdapterMethod`/`OptionalAdapterMember` en `types.ts`; sin helper `RequiredAdapter` (sin consumidor, ver `plan.md`).
- [x] Tests unitarios de tipo (no conformidad runtime) para las firmas del contrato — `packages/db/tests/adapter-contract.test.ts` (`Equal`/`RequiredKeys`/`OptionalKeys`, `@ts-expect-error` de optionales y de incompletos), verificados por `pnpm --filter @flexicms/db typecheck` y `pnpm typecheck`.

## Fase 2 — Registro y validación (R3)

- [x] Validar el adapter en `defineConfig()` con error explícito si faltan métodos obligatorios — `packages/core/src/flexi/index.ts` (`assertConformingAdapter`, tras componer plugins); tests en `packages/db/tests/adapter-validation.test.ts`.
- [x] Resolver capacidades una sola vez (registro/flag) y eliminar los `typeof` dispersos en el core — `packages/db/src/capabilities.ts` (`adapterCapabilities`, WeakMap por instancia); consumido por `packages/db/src/migrate.ts` (transactions), `packages/core/src/collections.ts` (versions/syncColumns), `packages/core/src/geo-where.ts` (geoCandidates/nativeGeo) y `packages/core/src/local-api/operations.ts` (distinct).
- [x] Reporte informativo de capacidades opcionales al inicializar — `reportAdapterCapabilities` (WeakSet, una vez por instancia) emitido desde `ensureSchema` (`packages/core/src/collections.ts`); `nativeGeo` excluido por ser estrategia de R1.3, no degradación.
- [x] Tests de inicialización con adapter incompleto y con capacidades parciales — `packages/db/tests/{adapter-validation,capabilities,migrate}.test.ts` (`pnpm test:adapter-interface`, 24 tests en verde).

## Fase 3 — Conformance (R4) — emparejada con `mongodb-adapter` F5

- [x] Suite de conformance del contrato: CRUD + identidad/timestamps (R2.2), where-operators con and/or anidados y el rechazo conforme de `all` (R2.1/where-operators R15), sort/limit/offset, select (R2.5), distinct, geo según `nativeGeo`/`geoCandidates` (R2.3), versions (R2.4) y transacciones con modo degradado como nota (transactions R1.2) — `packages/db/src/conformance.ts`.
- [x] Exportada para que un adapter custom pueda auto-verificarse contra su motor — subpath `@flexicms/db/conformance` (`runDatabaseConformance`, patrón de `test/__helpers/upload-conformance.ts`: aserción por adapter, no contador).
- [x] CI: Memory siempre + Postgres condicional `DATABASE_URL` + Mongo condicional `MONGO_URI` — `test/db-conformance/database-conformance.int.spec.ts` (`pnpm test:db-conformance`; memory 17 checks en verde, adapters live en skip verificado).
- [x] Ambos adapters existentes conformes en verde — memory ✅ (17/17, `MemoryDatabase` extendido a operadores completos de `Where`); **live 2026-12-11: Postgres 18/18 + Mongo 18/18** (`DATABASE_URL`/`MONGO_URI` rs0; ids portables + hook `newId`, fixes del adapter en `../mongodb-adapter/` F6).

## Fase 4 — Docs y cierre — pendiente (requiere las fases 3–5 de las specs del bloque)

- [ ] Ejemplo mínimo de adapter custom en la documentación del paquete.
- [ ] Referencias cruzadas desde `migrations/`, `transactions/`, `postgres-adapter/` y `mongodb-adapter/` (las fases de esas specs deben existir para referenciarlas).
- [ ] Marcar el DoD de `spec.md` según evidencia y actualizar `plan.md`, `tasks.md` y `specs/README.md` en el mismo commit.
