# Tasks MongoDB Adapter — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-11-25
- **Estado:** 📐 Propuesta. Base funcional operativa; ninguna fase iniciada.

## Fase 1 — Conexión (R1)

- [ ] `uri` → `url` (alias deprecado), validación de URL y `connectOptions` del driver.
- [ ] Mantener `client`/`dbName` documentados como extras para tests.
- [ ] Tests unitarios de opciones y errores de conexión.

## Fase 2 — Acceso directo (R2)

- [ ] Registro de handles por slug; exponer `flexicms.db.collections[slug]`, `.globals`, `.versions[slug]` nativas.
- [ ] Documentar la responsabilidad del consumidor (sin casting/validación ni access control).
- [ ] Tests de nombres de colección/sufijos de versiones y acceso directo con el driver.

## Fase 3 — Opciones de documento (R3.5–R3.9)

- [ ] `allowAdditionalKeys` (default `false`, strip de claves fuera de schema) con test explícito.
- [ ] `allowIDOnCreate`, `disableFallbackSort`, `useBigIntForNumberIDs`, `useAlternativeDropDatabase`.
- [ ] `bulkOperationsSingleTransaction` junto a la Fase 3 de `../transactions/`.
- [ ] Tests por opción con `MONGO_URI` condicional.

## Fase 4 — Collation y compatibilidad (R3.4, R4)

- [ ] `collation` con threading del locale de petición (tras `../../configuration/localization/`).
- [ ] `compatibilityOptions` para DocumentDB/Cosmos/Firestore con limitaciones documentadas.
- [ ] Tests de collation (sort con acentos/idiomas).

## Fase 5 — Conformance y cierre

- [ ] Suite de conformance común con Postgres: where-operators, geo, `distinct`, versiones.
- [ ] Decisión explícita de R3.10–R3.14 (`collectionsSchemaOptions`, `autoPluralization`, `useJoinAggregations`, `usePipelineInSortLookup`, `disableIndexHints`): implementadas, diferidas con justificación o n/a.
- [ ] Marcar el DoD de `spec.md` según evidencia y actualizar `plan.md`, `tasks.md` y `specs/README.md` en el mismo commit.
