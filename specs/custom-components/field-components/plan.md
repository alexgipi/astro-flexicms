# Plan Field Components — slots de `admin.components` por campo

Brechas frente al contrato de `spec.md` y enfoque. `specs/README.md` es la fuente de progreso.

- **Última actualización:** 2026-12-18
- **Estado:** ✅ `Field`/`beforeInput`/`afterInput` implementados (Fases 1–3; R1–R6) y verificados por SSR (Fase 4). ✅ Fases 5–6 implementadas y verificadas: `Cell` (R8) y `Label`/`Error`/`Description` (R9–R11). ✅ `Field: false` desactiva el render del campo en el formulario (R5.6). ⏳ Solo queda el QA visual en navegador del ejemplo. `pnpm test:field-components` (11), `pnpm test` (776 passed), typechecks y build del template en verde.

## Estado actual

- El contrato fue ejecutado en `odd/tasks/custom-components-importmap.md` (S1–S13 / T1–T8) y corroborado por los commits `3110912`, `5a77e58`, `58f91eb`, `41bdee9`, `4156021`, `8fff775` y `b885a7a`. Antes de esta reconciliación no existía spec en `specs/` que lo representara: `fields/common` R9 lo declaraba fuera de scope y `root-components` solo mencionaba "contratos propios".
- Fase 1 cerrada: `AdminField.components`, `ClientAdminField.components` y `FormFieldMeta.components` con los tres slots; `toClientField` incluye `components` en la whitelist. Evidencia: `packages/core/src/flexi/types.ts:151`, `client-field.ts:62`/`:163`, `admin/form-meta.ts:54`.
- Fase 2 cerrada: `normalizeRef`/`aliasFor`, `discoverComponents` (colecciones, globals y campos anidados, dedup y orden), `generateImportMapContent`, script write-if-changed y plugin de Vite (`buildStart`; en dev `change` inmediato y `add`/`unlink` con debounce de 200 ms). Evidencia: `packages/core/src/import-map/{normalize,discover,generate,vite-plugin}.ts`, `packages/core/scripts/generate-import-map.ts`, `templates/basic/importMap.js`.
- Fase 3 cerrada: `FieldRenderer.svelte` resuelve `Field` desde `importMap` y renderiza `beforeInput`/`afterInput` alrededor del input (custom o estándar) con props compartidos y `handleCustomInput`. No queda `fieldComponentRegistry.ts`. Evidencia: `packages/astro/src/components/admin/FieldRenderer.svelte:161`, `:340`, `:360`, `:812`. `Field: false` se añadió el 2026-12-18: `isFieldRenderable` oculta el campo y el descubrimiento ignora el valor `false` (`test/core/unit/field-access.unit.spec.ts`).
- Fase 4 cerrada salvo QA visual: `test/astro/ssr/field-components.spec.ts` verifica compilación SSR de los tres componentes implicados, el orden `beforeInput → Field/FieldWrapper → afterInput`, el reemplazo por `Field` y los fallbacks. La cobertura de descubrimiento ejecutable vive en `test/core/unit/field-components-discover.unit.spec.ts` (el test dentro de `packages/core/src/import-map/discover.test.ts` no lo corre ningún script de la suite).
- Ejemplo consumidor vivo: `templates/basic/src/collections/products.ts` (campo `priceInEUREnabled` dentro de un `row` con los tres slots; campo `variants` con `beforeInput`; campo `priceInEUR` con `Cell`/`Label`/`Error`/`Description` y columna añadida a `defaultColumns`), componentes en `templates/basic/src/custom-fields/` e `importMap.js` regenerado con 19 refs.

## Brechas frente al contrato

| # | Brecha | Requisitos | Estado |
| --- | --- | --- | --- |
| G1 | Tipado y serialización de `Field`/`beforeInput`/`afterInput` en config, cliente y meta del form | R1 | ✅ Fase 1 (ODD T1). |
| G2 | Convención de refs canónicas, `#Export` y errores con ubicación | R2 | ✅ Fase 2 (ODD T3). |
| G3 | Descubrimiento desde config real (colecciones/globals y anidados), dedup y orden | R3 | ✅ Fase 2 (ODD T2/T5). |
| G4 | `importMap.js` ESM determinista, write-if-changed y generación en dev/build | R4 | ✅ Fase 2 (ODD T6). |
| G5 | Reemplazo por `Field` e inserción antes/después sin render duplicado | R5 | ✅ Fase 3 (ODD T4/T7). |
| G6 | Props compartidos y escritura en el draft por path | R6 | ✅ Fase 3. |
| G7 | Delimitación frente a otros componentes y a React/Payload | R7 | ✅ Fase 3 (documental; `Filter`/`Diff` diferidos). |
| G8 | Verificación SSR de los tres slots y QA visual del ejemplo | DoD | ✅ SSR (`test/astro/ssr/field-components.spec.ts`); ⏳ QA visual en navegador. |
| G9 | `Cell` tipado, descubierto y renderizado en la tabla del List View con props de celda | R8 | ✅ Fase 5 (`CollectionView.svelte` + meta de columnas en las dos páginas del listado). |
| G10 | `Label` en `FieldWrapper` (solo rama estándar, Opción A) | R9 | ✅ Fase 6. |
| G11 | `Error` en `FieldWrapper` para el error de validación del campo | R10 | ✅ Fase 6. |
| G12 | `Description` en `FieldWrapper` con precedencia sobre `admin.description` | R11 | ✅ Fase 6. |

## Enfoque y límites

- **Por qué una spec nueva:** el código ya implementa la feature, pero `specs/README.md` no la contaba y `fields/common` R9 decía lo contrario. La spec se escribe a posteriori, marcando como hechas solo las partes con evidencia de código y dejando explícita la verificación pendiente.
- **Un solo mecanismo de resolución:** los paths viajan serializados al Admin y se resuelven en `importMap`. No se reintroduce el registro manual eliminado en ODD T7; añadir un componente implica regenerar el mapa (lo hace el watcher/build), pero no cambiar el renderer.
- **Comportamiento del renderer:** los tres slots viven en la rama de input estándar de `FieldRenderer.svelte`. Cuando `Field` está configurado, ese componente sustituye a `FieldWrapper` + input; `beforeInput` se emite antes y `afterInput` después. Los contenedores de layout (`row`, `collapsible`, `tabs`, `group`) y `ui` quedan fuera porque tienen ramas propias.
- **Estado del draft:** `oninput` del campo propio dispara validación; otros paths se redirigen por contexto (`updateDraftPath`). Los custom components no acceden directamente al store global del form.
- **Qué no se reabre:** `Filter`/`Diff` (diferidos), componentes de blocks/Lexical, slots raíz, providers y views. `typescript/ts-plugin/` sigue diferida: las refs son `string | string[]` y la validación es en generación, no en IDE.
- **`Cell`/`Label`/`Error`/`Description` entran en esta spec (no una por slot):** comparten namespace (`field.admin.components`), refs, descubrimiento e import map con los ya implementados; la referencia los agrupa en una sola sección y `root-components` sienta el precedente de varios slots por spec. Se separan por fases porque las superficies difieren: `Cell` en el List View (SSR-first) y `Label`/`Error`/`Description` en `FieldWrapper` (Edit View).
- **Opción A (decidida 2026-12-14):** `Field` sigue siendo reemplazo total; `Label`/`Error`/`Description` solo actúan en la rama estándar. Configurar `Field` + esos slots los deja sin efecto, sin reestructurar el renderer ni romper el contrato implementado. La Opción B (custom `Field` dentro de `FieldWrapper`) queda descartada y registrada como fuera de alcance.
- **Props de `Cell`:** la referencia ya le da props de tabla distintos de los de Field; la adaptación FlexiCMS mantiene el SSR-first del listado (sin fetch inicial) y pasa `cellData`/`rowData`/`link`/`columnIndex` ya serializados. La primera columna conserva su `<a>` del listado y el componente custom sustituye solo el contenido, para no anidar enlaces.
- **`FieldWrapper` con Svelte 5:** al añadir `{@render}` para los snippets de label se migró el `<slot />` original a `children?: Snippet` + `{@render children?.()}` (Svelte prohíbe mezclar ambas sintaxis). Lo hace `FieldRenderer.svelte` pasando el input como children implícito, sin cambios en sus call sites.
- **Evidencia y upkeep:** toda casilla marcada cita una ruta de código, un test o una fase de `tasks.md`; al cerrar cada fase se actualizan `spec.md`, `plan.md`, `tasks.md` y `specs/README.md` en el mismo commit.

## Fases

1. **Contrato (Fase 0):** crear `spec.md`/`plan.md`/`tasks.md`, enlazar desde `fields/common`, `root-components` y `specs/README.md`. ✅
2. **Tipos + import map (Fases 1–2):** ✅ ya ejecutado en ODD T1–T3/T5–T7; documentado con rutas de código.
3. **Render del Admin (Fase 3):** ✅ ya ejecutado en ODD T4; `FieldRenderer.svelte` con props y `handleCustomInput`.
4. **Verificación (Fase 4):** ✅ test SSR de reemplazo/orden (`test/astro/ssr/field-components.spec.ts`); ⏳ QA visual en navegador y cierre del upkeep en `specs/README.md`.
5. **`Cell` en el List View (Fase 5):** ✅ tipos + descubrimiento + render en `CollectionView.svelte` con props de celda y fallback estándar.
6. **`Label`/`Error`/`Description` en el form (Fase 6):** ✅ render en `FieldWrapper.svelte` (Opción A), precedencia de `Description` sobre `admin.description`, ejemplo ampliado y tests.
