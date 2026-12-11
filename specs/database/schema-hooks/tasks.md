# Tasks Schema Hooks (Drizzle) — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-11
- **Estado:** 📐 Propuesta — sin fases ejecutadas; decisión vigente: diferir con desviación arquitectónica (R7/R8 de `../postgres-adapter/`). Vías idiomáticas actuales: `../migrations/` y `../indexes/` R4.

## Fase 0 — Decisión (ya tomada, 2026-12-11)

- [x] Decidir diferir R7/R8 (`beforeSchemaInit`/`afterSchemaInit`) con desviación arquitectónica, documentado en `../postgres-adapter/spec.md`, `tasks.md` y `specs/README.md`.
- [x] Crear esta spec (`schema-hooks`) como vehículo de decisión futura.
- [ ] Reabrir la decisión (solo si aparece un driver real: migración de BD existente, columnas/índices no expresables, o generación de `schema.ts`).

## Fase 1 — Diseño (solo si se reabre)

- [ ] Fijar el alcance: implementar hooks "como Payload" vs. alternativa R9 (capa declarativa solo para hooks/generación, ejecución sobre DDL crudo).
- [ ] Decidir si `generateSchemaOutputFile` (R6) entra en el mismo bloque o se difiere.
- [ ] Actualizar `../postgres-adapter/` (R7/R8/R9) para enlazar aquí y revertir la decisión de diferir.

## Fase 2 — Capa declarativa (R5) (solo si se reabre)

- [ ] Materializar `schema.tables[slug]` (`pgTable`) desde la config en `packages/db/src/postgres.ts`.
- [ ] Alimentar hooks y (opcionalmente) push/migraciones sin romper idempotencia.
- [ ] Tests unit de materialización (columnas, tipos, índices).

## Fase 3 — Hooks públicos (R1–R4) (solo si se reabre)

- [ ] `beforeSchemaInit` en `PostgresAdapterOptions` con args `{ schema, adapter }`.
- [ ] `afterSchemaInit` con args `{ schema, extendTable, adapter }`.
- [ ] Utilidad `extendTable({ table, columns, extraConfig })`.
- [ ] `adapter.rawTables` mutable desde hooks.
- [ ] Detección de solapamiento de nombres de tabla (R8).
- [ ] Tests unit/int de hooks (inyección de tabla, columna extra, índice compuesto).

## Fase 4 — Generación (R6) (solo si se reabre)

- [ ] Emitir fichero `schema.ts` desde el schema materializado (+ hooks/rawTables).
- [ ] Test de snapshot.

## Fase 5 — Compatibilidad y cierre (solo si se reabre)

- [ ] Verificar compatibilidad con push (`ensureSchema`) y migraciones (`pnpm test:migrations`).
- [ ] Verificar frontera multi-motor (Mongo sin cambios; conformance verde).
- [ ] Consolidar miembros en `../adapter-interface/` si aplica; cross-refs y `specs/README.md`.
- [ ] Marcar DoD de `spec.md` según evidencia y actualizar `plan.md`/`tasks.md`/`specs/README.md`.

## Notas de verificación (si se implementa)

- `pnpm test:adapter-interface`, `pnpm test:migrations`, `pnpm test:db-conformance`.
- `pnpm --filter @flexicms/db typecheck`.
- Cross-refs: `../postgres-adapter/`, `../migrations/`, `../indexes/`, `../adapter-interface/`.