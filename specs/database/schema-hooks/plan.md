# Plan Schema Hooks (Drizzle) — FlexiCMS

Análisis de la decisión futura frente al contrato (`spec.md`) y enfoque candidato.

- **Última actualización:** 2026-12-11
- **Estado:** 📐 Propuesta — no implementada. Decisión vigente: diferir con desviación arquitectónica (R7/R8 de `../postgres-adapter/`); vías idiomáticas actuales: `../migrations/` y `../indexes/` R4. Esta spec fija el diseño por si se reabre.

## Estado actual (por qué no se implementó)

- `drizzle-orm` se usa en `packages/db/src/postgres.ts` como **constructor de SQL parametrizado** (`sql`/`sql.identifier`/`sql.param`/`sql.join`) + pool/transacciones, no como schema declarativo. No existe ningún objeto `pgTable` generado desde la config.
- El esquema nace del DDL crudo idempotente: `postgresColumnType(field)` → `createTable`/`ensureColumns`/`ensureIndexes` (`packages/db/src/postgres.ts`), orquestado por `ensureSchema` (`packages/core/src/collections.ts`), con diff y migraciones versionadas (`packages/db/src/schema-diff.ts`, `migrate.ts`, CLI `migrate:create`).
- Payload puede exponer `schema.tables`/`extendTable`/`rawTables` porque su adapter **construye** objetos `pgTable` desde la config antes del DDL. Replicarlo exige introducir esa capa (R5), que hoy no existe ni tiene consumidores propios.

## Brechas frente al contrato (si se decidiera implementar)

| # | Brecha | Requisito | Prioridad |
|---|--------|-----------|-----------|
| G1 | No existe la capa declarativa config → `pgTable` (prerrequisito) | R5 | Alta (si se implementa) |
| G2 | `beforeSchemaInit` no expuesto | R1 | Media |
| G3 | `afterSchemaInit` + `extendTable` no expuestos | R2/R3 | Media |
| G4 | `rawTables` no existe como API pública | R4 | Media |
| G5 | `generateSchemaOutputFile` no implementado | R6 | Baja |
| G6 | Detección de solapamiento de nombres de tabla | R8 | Media |

## Enfoque candidato (si se reabre la decisión)

1. **Fase 1 — Decisión y diseño:** reabrir R7/R8 en `../postgres-adapter/` enlazando aquí; fijar si la capa declarativa (G1) se construye o si se reutiliza la repr. cruda.
2. **Fase 2 — Capa declarativa (R5):** materializar `schema.tables[slug]` desde la config, alimentando hooks y (opcionalmente) push/migraciones. **Recomendación:** usarla solo como input de hooks/generación, manteniendo la ejecución sobre DDL crudo (R9 alternativa) para no arriesgar el pipeline probado.
3. **Fase 3 — Hooks (R1–R4):** `beforeSchemaInit`/`afterSchemaInit` + `extendTable` + `rawTables`, con degradación explícita si falta la capa.
4. **Fase 4 — Generación (R6):** emitir `schema.ts` desde el schema materializado (+ hooks/rawTables).
5. **Fase 5 — Compatibilidad y cierre:** R8, R9 (push/migraciones), R7 (frontera multi-motor), conformance y cross-refs.

## Decisiones y riesgos

- **Coste real = G1 (capa declarativa)**, no los hooks en sí. Sin ese prerrequisito, R1–R4 son imposibles.
- **Ventaja de diferir (decisión vigente):** los casos de uso tienen vía idiomática ya implementada y probada (migraciones, índices compuestos). La capa declarativa sería infraestructura sin consumidores propios hasta que aparezca un driver real (p. ej. migrar una BD existente).
- **Riesgo si se implementa "como Payload" (todo-drizzle-declarativo):** rompería el push idempotente y la detección de data-loss ya probados, y reabriría el problema de columnas por locale (Payload lo sufre; FlexiCMS lo evita con JSONB inline).
- **Recomendación:** mantener diferido (Opción A) hasta que exista un driver concreto; entonces implementar con la alternativa R9 (capa declarativa solo para hooks/generación, ejecución sobre DDL crudo).

## Cuándo reabrir

- Necesidad de migrar una BD existente a FlexiCMS (caso original de `beforeSchemaInit`).
- Necesidad de columnas/índices no expresables en la config ni vía migraciones/índices declarativos.
- Demanda de generación de `schema.ts` de Drizzle para consumo externo.

Si ninguno aparece, mantener diferido indefinidamente es una decisión válida y ya documentada.