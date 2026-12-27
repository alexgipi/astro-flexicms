# Tasks Field Components — slots de `admin.components` por campo

Checklist de ejecución. Ver `plan.md` para brechas/enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-26
- **Estado:** ✅ Implementada y verificada (Fases 1–6 + QA visual en navegador 2026-12-26): `Field`/`beforeInput`/`afterInput` (SSR), `Cell` y `Label`/`Error`/`Description` con QA visual del ejemplo activo; `Field: false` desactiva el campo.

## Fase 0 — Contrato y reconciliación

- [x] Crear `spec.md`, `plan.md` y `tasks.md` bajo `specs/custom-components/field-components/` a partir de `odd/tasks/custom-components-importmap.md`.
- [x] Registrar la spec en la tabla de `specs/README.md` (área `custom-components`: 2 → 3 specs).
- [x] Actualizar `fields/common` R9: `Field`/`beforeInput`/`afterInput` pasan de fuera de scope a implementados en esta spec; el resto de `admin.components.*` se mantiene fuera de alcance (hasta la ampliación de la casilla siguiente).
- [x] Actualizar `root-components` ("reemplazos a nivel de Field, cubiertos por sus contratos propios") para enlazar esta spec.
- [x] Ampliar el contrato con `Cell`/`Label`/`Error`/`Description` (R8–R11, 2026-12-14): misma spec, fases separadas por vista; `Filter`/`Diff` diferidos explícitamente.
- [x] Registrar la decisión de Opción A: `Field` es reemplazo total y `Label`/`Error`/`Description` solo actúan en la rama estándar.

## Fase 1 — Tipos y serialización (R1; ODD T1)

- [x] `AdminField.components` con `Field?: string`, `beforeInput?: string | string[]`, `afterInput?: string | string[]` (`packages/core/src/flexi/types.ts`).
- [x] Misma forma en `ClientAdminField` y `FormFieldMeta` (`packages/core/src/flexi/client-field.ts`, `admin/form-meta.ts`).
- [x] `components` incluido en la whitelist de `toClientField` (`client-field.ts`): config → Admin 100% JSON-serializable.

## Fase 2 — Import map (R2–R4; ODD T2/T3/T5/T6/T7)

- [x] `normalizeRef`/`aliasFor`: path canónico, `#Export` para módulos no Svelte, error en `.svelte#Export`, aliases `${base}_${índice}` (`packages/core/src/import-map/normalize.ts`).
- [x] `discoverComponents`: recorre colecciones, globals, `fields`/`tabs`/`blocks` anidados; lee los tres slots de campo y los slots raíz; dedup y orden determinista (`packages/core/src/import-map/discover.ts`).
- [x] Errores de referencia con ubicación (`<slug>.<name>.admin.components.<slot>`).
- [x] `generateImportMapContent`: ESM con imports estáticos y `export const importMap`; tipo `ImportMap` (`generate.ts`, `types.ts`).
- [x] Script `generate-import-map.ts`: carga `flexicms.config.ts`, compara y escribe solo si cambia.
- [x] Plugin de Vite: `buildStart` + watcher de `flexicms.config.ts`/`src/collections`/`src/globals` con debounce de 200 ms, sin bucles con `importMap.js` (`vite-plugin.ts`).
- [x] Resolución del script para monorepo y app consumidora, con `cmd.exe /c npx tsx` en Windows.
- [x] `templates/basic/importMap.js` generado con las refs de campo y del root; migración de refs canónicas (ODD T5).
- [x] Sin `fieldComponentRegistry.ts` ni fallback manual (ODD T7).

## Fase 3 — Render del Admin (R5–R7; ODD T4)

- [x] `FieldRenderer.svelte` resuelve `field.components.Field` desde `importMap` y sustituye el renderer estándar (sin duplicado).
- [x] `beforeInput` se renderiza antes del componente `Field`/input estándar y `afterInput` después; ambos respetan el orden de listas.
- [x] Props compartidos por los tres slots (`field`, `path`, `value`, `initialValue`, `data`, `initialData`, `sibling`, `errors`, `mode`, `id`, `disabled`, `draftsEnabled`, `flushDraft`, `onJoinRefresh`, `oninput`).
- [x] `handleCustomInput` valida el path propio y redirige otros paths por `updateDraftPath`/`oninput`.
- [x] Ámbito limitado a la rama de input estándar; contenedores de layout y `ui` sin estos slots.
- [x] `Field: false` desactiva el render del campo en el formulario (paridad Payload; `isFieldRenderable` + descubrimiento ignora `false`). Evidencia: `packages/core/src/admin/field-access.ts`, `packages/core/src/import-map/discover.ts`, `test/core/unit/field-access.unit.spec.ts`.
- [x] Ejemplo consumidor: `templates/basic/src/collections/products.ts` con `Field` + `beforeInput` + `afterInput` en `priceInEUREnabled`, y `beforeInput` en `variants`; componentes en `templates/basic/src/custom-fields/`.

## Fase 4 — Verificación y cierre (ODD T8, parcial)

- [x] Evidencia de generación real: `templates/basic/importMap.js` versionado con las refs de campo.
- [x] Cobertura unitaria de descubrimiento del import map en `packages/core/src/import-map/discover.test.ts` (slots raíz, dedup y caso vacío).
- [x] Unit/SSR spec específica de campo: `Field` sustituye al input estándar y `beforeInput`/`afterInput` renderizan en orden, con un config de prueba que use los tres slots. Evidencia: `test/astro/ssr/field-components.spec.ts` y `test/core/unit/field-components-discover.unit.spec.ts` (11 tests).
- [x] QA visual en navegador del ejemplo activo de `templates/basic` (2026-12-26): celda custom `priceInEUR` del listado (`10,00 €`/`24,99 €`/`24,00 €`/`—` con `data-field`/`data-link`), `Label`/`Description`/`Error` custom en el form (`Price (EUR cents)`, `Descripción custom: 1000 ¢ en priceInEUR` reactiva y `⚠ El importe no puede ser negativo.` al publicar `-5`) y `Field` custom `CustomCheckbox` en `variants` (`[x] CUSTOM CHECKBOX`). `beforeInput`/`afterInput` siguen verificados por SSR (`test/astro/ssr/field-components.spec.ts`) porque el ejemplo de `products` los desactivó en `aff85fe`.
- [x] Al cerrar la fase: actualizar en el mismo commit `spec.md` (DoD), `plan.md`/`tasks.md` (`Estado`) y `specs/README.md`.

## Fase 5 — `Cell` en el List View (R8)

- [x] `components.Cell?: string` en `AdminField.components` + propagación a `ClientAdminField`, `FormFieldMeta` y a la meta de columnas del listado (`c/[collection].astro` y `c/[collection]/trash/index.astro`).
- [x] Descubrimiento del slot en `discover.ts` (mismo recorrido/dedup que los slots existentes). Evidencia: `test/core/unit/field-components-discover.unit.spec.ts`.
- [x] Render en `CollectionView.svelte`: resolución desde `importMap`, fallback a la celda estándar sin configurar y compatibilidad con SSR-first, orden, filtrado y paginación.
- [x] Props de celda: `cellData`, `rowData`, `field`, `collectionSlug`, `link`, `columnIndex`.
- [x] Ejemplo en `templates/basic` (columna custom `priceInEUR` de `products`) e `importMap.js` regenerado.
- [x] Test SSR: celda custom renderizada y fallback estándar (`test/astro/ssr/field-components.spec.ts`).

## Fase 6 — `Label`/`Error`/`Description` en el form (R9–R11)

- [x] `components.Label`/`Error`/`Description` (referencias singulares) tipados y serializados como los slots existentes (`types.ts`, `client-field.ts`, `form-meta.ts`).
- [x] Descubrimiento de los tres slots en `discover.ts`. Evidencia: `test/core/unit/field-components-discover.unit.spec.ts`.
- [x] Render en `FieldWrapper.svelte` con Opción A: solo en la rama estándar; `Field` custom los deja sin efecto (rama `{#if CustomComponent}` de `FieldRenderer.svelte`). `FieldWrapper` migra su `<slot>` a `{@render children?.()}` (Svelte 5 no permite mezclar ambos).
- [x] `Label`: props `label` (resuelto con idioma/fallback), `required`, `htmlFor`.
- [x] `Error`: props `error`, `path`, `field`; solo con error activo; presentación sin mutar el estado del form.
- [x] `Description`: precedencia sobre `admin.description`; props de solo lectura (`field`, `path`, `value`, `data`, `sibling`, `mode`).
- [x] Ejemplo en `templates/basic` (`priceInEUR`) e `importMap.js` regenerado.
- [x] Tests SSR: reemplazos activos, fallbacks estándar y sin efecto cuando `Field` está configurado (`test/astro/ssr/field-components.spec.ts`).
- [x] Al cerrar las Fases 5–6: actualizar en el mismo commit `spec.md` (DoD), `plan.md`/`tasks.md` (`Estado`) y `specs/README.md`.
