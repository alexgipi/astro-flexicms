# Tasks Interface de Adapter — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-11-26
- **Estado:** ⚠️ Fases 1–2 completadas (contrato formal + resolvedor de capacidades y validación en `defineConfig`); F3 conformance y F4 docs pendientes, emparejadas con `mongodb-adapter` F5/cierre del bloque.

## Fase 1 — Contrato formal (R1, R2)

- [x] JSDoc completa de `DatabaseAdapter` alineada con R1 (obligatorios/opcionales/flags) y R2 (garantías) — `packages/db/src/types.ts`; firmas verificadas por las aserciones de tipo de `packages/db/tests/adapter-contract.test.ts`.
- [x] Declarar explícitamente obligatorios vs opcionales en el tipo — unions `RequiredAdapterMethod`/`OptionalAdapterMethod`/`OptionalAdapterMember` en `types.ts`; sin helper `RequiredAdapter` (sin consumidor, ver `plan.md`).
- [x] Tests unitarios de tipo (no conformidad runtime) para las firmas del contrato — `packages/db/tests/adapter-contract.test.ts` (`Equal`/`RequiredKeys`/`OptionalKeys`, `@ts-expect-error` de optionales y de incompletos), verificados por `pnpm --filter @flexicms/db typecheck` y `pnpm typecheck`.

## Fase 2 — Registro y validación (R3)

- [x] Validar el adapter en `defineConfig()` con error explícito si faltan métodos obligatorios — `packages/core/src/flexi/index.ts` (`assertConformingAdapter`, tras componer plugins); tests en `packages/db/tests/adapter-validation.test.ts`.
- [x] Resolver capacidades una sola vez (registro/flag) y eliminar los `typeof` dispersos en el core — `packages/db/src/capabilities.ts` (`adapterCapabilities`, WeakMap por instancia); consumido por `packages/db/src/migrate.ts` (transactions), `packages/core/src/collections.ts` (versions/syncColumns), `packages/core/src/geo-where.ts` (geoCandidates/nativeGeo) y `packages/core/src/local-api/operations.ts` (distinct).
- [x] Reporte informativo de capacidades opcionales al inicializar — `reportAdapterCapabilities` (WeakSet, una vez por instancia) emitido desde `ensureSchema` (`packages/core/src/collections.ts`); `nativeGeo` excluido por ser estrategia de R1.3, no degradación.
- [x] Tests de inicialización con adapter incompleto y con capacidades parciales — `packages/db/tests/{adapter-validation,capabilities,migrate}.test.ts` (`pnpm test:adapter-interface`, 24 tests en verde).

## Fase 3 — Conformance (R4) — pendiente, emparejada con `mongodb-adapter` F5

- [ ] Extraer la suite de conformance desde las verificaciones por feature existentes (CRUD, where, sort/paging, select/populate, distinct, geo, versiones, transacciones).
- [ ] Exportarla para que un adapter custom pueda auto-verificarse contra su motor.
- [ ] CI: Postgres live + Mongo condicional `MONGO_URI`.
- [ ] Ambos adapters existentes conformes en verde.

## Fase 4 — Docs y cierre — pendiente (requiere las fases 3–5 de las specs del bloque)

- [ ] Ejemplo mínimo de adapter custom en la documentación del paquete.
- [ ] Referencias cruzadas desde `migrations/`, `transactions/`, `postgres-adapter/` y `mongodb-adapter/` (las fases de esas specs deben existir para referenciarlas).
- [ ] Marcar el DoD de `spec.md` según evidencia y actualizar `plan.md`, `tasks.md` y `specs/README.md` en el mismo commit.
