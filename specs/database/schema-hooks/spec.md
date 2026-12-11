# Spec Schema Hooks (Drizzle) — FlexiCMS

- **Referencia:** `docs/database/postgres.mdx` (sección "Drizzle schema hooks": `beforeSchemaInit`/`afterSchemaInit`, `extendTable`, `rawTables`); `specs/database/postgres-adapter/spec.md` (R7/R8/R9).
- **Ámbito:** Decisión futura sobre si y cómo exponer la **capa declarativa de esquemas de Drizzle** (`pgTable`) en el adapter de Postgres de FlexiCMS, para extender la estructura de BD con tablas/columnas/índices que el CMS no gestiona (preservar DBs existentes al migrar, columnas extra, índices compuestos no soportados por la config), y generar el fichero de schema Drizzle. **No implementado hoy**; existe como propuesta para decidir más adelante.
- **Última actualización:** 2026-12-11
- **Estado:** 📐 Propuesta — no implementada. Decisión vigente (2026-12-11): diferir R7/R8 de `../postgres-adapter/` con desviación arquitectónica; los casos de uso tienen vía idiomática en `../migrations/` (tablas/columnas no gestionadas) y `../indexes/` R4 (índices compuestos declarativos). Esta spec fija el diseño candidato por si se reabre la decisión.
- **Depende de:** `../postgres-adapter/` (R7/R8/R9, opciones del adapter), `../migrations/` (runner/diff, `migrate:create`), `../indexes/` (índices compuestos declarativos), `../adapter-interface/` (frontera multi-motor, R17 de postgres-adapter).
- **Motivación (casos de uso de Payload):** (1) preservar una BD existente al migrar a FlexiCMS (introspección Drizzle → `pgTable` inyectados con `beforeSchemaInit`); (2) añadir columnas/índices que no están en la config (`afterSchemaInit` + `extendTable`); (3) generar el fichero `schema.ts` de Drizzle (`generateSchemaOutputFile`/`rawTables`).

## Requisitos (diseño candidato)

### Superficie pública (idéntica a Payload, adapter-scoped)

- **R1** `beforeSchemaInit: Array<({ schema, adapter }) => schema>` en `postgresAdapter()`. Se ejecuta **antes** de construir el schema; permite añadir tablas (`pgTable`) y mutar `adapter.rawTables`. Devuelve el `schema` (con `tables`).
- **R2** `afterSchemaInit: Array<({ schema, extendTable, adapter }) => schema>` en `postgresAdapter()`. Se ejecuta **después** de construir el schema; permite modificar tablas existentes (columnas/índices no soportados por la config).
- **R3** Utilidad `extendTable({ table, columns, extraConfig })` expuesta en los args de R2, con la misma semántica que Payload (columnas Drizzle + `extraConfig` para índices).
- **R4** Mutación de `adapter.rawTables` (repr. SQL interno) desde R1, para que lo añadido aparezca en `migrate:create` y en el schema generado (paridad con la nota de Payload sobre `generate:db-schema`).

### Prerrequisito arquitectónico

- **R5** **Capa declarativa de schema** (config → objetos `pgTable`): hoy el esquema está implícito en el DDL crudo (`postgresColumnType` → `CREATE TABLE`/`ADD COLUMN`). Para exponer R1–R4 hay que materializar primero un objeto `schema.tables[slug]` desde la config. Esta capa es el coste real de la feature y el motivo de la diferida.
- **R6** `generateSchemaOutputFile` (equivalente a R9 de `../postgres-adapter/`): generar el fichero Drizzle `schema.ts` desde el schema materializado (incluyendo lo añadido por hooks/rawTables).

### Fronteras y compatibilidad

- **R7** Los hooks viven **solo en las opciones del adapter de Postgres**, no en `DatabaseAdapter` ni en la config global — preserva la frontera multi-motor (paridad con Payload, donde `db-mongodb` no los tiene). MongoDB no se ve afectado.
- **R8** Detección de solapamiento de nombres de tabla: si una tabla añadida coincide con el `dbName`/slug de una colección, error o warning explícito (Payload lo deja al usuario; FlexiCMS debería detectarlo).
- **R9** Compatibilidad con el pipeline existente: el schema materializado (R5) debe alimentar **tanto** el push idempotente (`ensureSchema`) **como** `migrate:create`/`schema-diff`, sin romper la idempotencia ni la detección de data-loss. Alternativa documentada: la capa declarativa se usa solo como input de hooks/generación y la ejecución sigue sobre DDL crudo (menor riesgo, recomendada).
- **R10** Limitación documentada (paridad con Payload): columnas/tablas añadidas por hooks **no** aparecen en el schema generado automáticamente salvo que se muten vía `rawTables` (R4) o se edite el fichero a mano.

### Desviaciones frente a Payload (si se implementa)

1. **Ejecución**: Payload ejecuta todo su DDL sobre el schema Drizzle; FlexiCMS mantendría el push idempotente + runner de migraciones actuales como capa de ejecución (ya probados). La capa declarativa solo alimenta hooks/generación.
2. **`localized`**: Payload genera columnas por locale; FlexiCMS persiste `localized` como JSONB inline — no se generan columnas por locale ni índices per-locale (paridad con `../indexes/` R6).
3. **`rawTables`**: repr. SQL interna propia (no la de Payload), alineada con `schema-diff.ts`.

## Definition of Done

- [ ] Decisión tomada y registrada aquí y en `../postgres-adapter/` (R7/R8/R9): implementar (→ Fases 2–5) o mantener diferido (→ estado actual).
- [ ] Si se implementa: R5 capa declarativa + R1/R2/R3/R4 con tests unit/int y conformance.
- [ ] Si se implementa: R6 generación de fichero con test de snapshot.
- [ ] R7 frontera multi-motor verificada (Mongo sin cambios; conformance verde).
- [ ] R8 detección de solapamiento con test.
- [ ] R9 compatibilidad con push/migraciones verificada (`pnpm test:migrations`).
- [ ] Cross-refs y `specs/README.md` actualizados en el mismo commit.

## Fuera de alcance (hoy)

- Implementación de R1–R6 (diferida; decisión vigente: `../migrations/` + `../indexes/` R4).
- Soporte en MongoDB (no aplica: no hay schema Drizzle en Mongo).
- Reemplazar el push/runner actual por Drizzle push/migrate.