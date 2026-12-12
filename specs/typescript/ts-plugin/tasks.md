# Tasks TypeScript Plugin — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-12
- **Estado:** 📐 Propuesta — sin fases ejecutadas; decisión vigente: diferir (ver `plan.md`).

## Fase 0 — Decisión (ya tomada, 2026-12-12)

- [x] Decidir diferir el ts-plugin y crear esta spec como vehículo de decisión futura (junto con `../generating-types/`, que sí queda activa).
- [ ] Reabrir la decisión (solo si aparece un driver real: custom-components estabilizado, demanda de usuarios, aliases en templates).

## Fase 1 — Contrato branded (solo si se reabre)

- [ ] Introducir `FlexiComponent` en `packages/core/src/flexi/types.ts` para `admin.components.*` y `AdminRootComponents`, manteniendo compatibilidad con `normalizeRef` (arrays incluidos).
- [ ] Verificar `packages/core/src/import-map/discover.test.ts` y typecheck global sin regresiones de runtime.

## Fase 2 — Detección (solo si se reabre)

- [ ] Package `@flexicms/typescript-plugin` con detección por tipo contextual `FlexiComponent` (R1) + shape estructural `false | RawFlexiComponent | FlexiComponent` (R2).
- [ ] `baseDir`: walk hasta el `flexicms.config.ts` más cercano + override por tsconfig (R9).
- [ ] Tests de detección (fixture tsconfig + config tipada).

## Fase 3 — Validación (solo si se reabre)

- [ ] Path validation (R3) y export validation con "Did you mean?" (R4), Svelte-aware (default export, `#default`).
- [ ] Autocomplete de paths y export names (R5) y go-to-definition (R6).
- [ ] Sin aliases de tsconfig (R8): limitación documentada.

## Fase 4 — Cierre (solo si se reabre)

- [ ] User doc de instalación (dev dependency, `compilerOptions.plugins`, workspace TS version en VS Code/Cursor).
- [ ] Cross-refs (`../../custom-components/`) y `specs/README.md` en el mismo commit.
- [ ] Marcar DoD de `spec.md` según evidencia y actualizar `plan.md`/`tasks.md`.

## Notas de verificación (si se implementa)

- `packages/core/src/import-map/discover.test.ts` + typecheck global (F1).
- Tests del plugin (F2–F3) + QA manual en VS Code/Cursor con la workspace TS version.
