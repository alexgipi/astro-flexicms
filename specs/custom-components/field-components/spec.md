# Spec Field Components — slots de `admin.components` por campo

- **Referencia:** `docs/custom-components/overview.mdx` y `docs/fields/overview.md` → sección "Custom Components" (Payload como inspiración; implementación FlexiCMS con Astro + Svelte 5 e import map).
- **Origen:** `odd/tasks/custom-components-importmap.md` (S1–S13, T1–T8): contrato ejecutado que esta spec formaliza dentro de `specs/`.
- **Ámbito:** `field.admin.components.*` en campos de colecciones y globals: `Field`, `beforeInput`/`afterInput` (implementados), `Cell`, `Label`, `Error`, `Description` (contratados, pendientes) y el generador de `importMap.js` compartido. `Filter` y `Diff` quedan diferidos.
- **Última actualización:** 2026-12-26
- **Estado:** ✅ `Field`/`beforeInput`/`afterInput` (R1–R6), verificación SSR (Fase 4) y `Cell`/`Label`/`Error`/`Description` (R8–R11, Fases 5–6) implementados y verificados. `Field: false` desactiva el render del campo en el formulario (paridad Payload; evidencia `packages/core/src/admin/field-access.ts`, `test/core/unit/field-access.unit.spec.ts`). QA visual en navegador completado el 2026-12-26 sobre el ejemplo activo de `templates/basic`: celda custom `priceInEUR` en el listado, `Label`/`Description`/`Error` de `priceInEUR` en el form y `Field` custom (`CustomCheckbox`) en `variants`; `beforeInput`/`afterInput` siguen cubiertos por SSR porque el template desactivó esos slots en `priceInEUREnabled` (`aff85fe`). `pnpm test:field-components` (11), `pnpm test` (776 passed), typechecks de core/astro/template y build del template en verde. `Filter`/`Diff` y blocks/Lexical siguen fuera de alcance.
- **Dependencias:** [`../root-components/`](../root-components/) (convención de refs e import map compartido), [`../../fields/common/`](../../fields/common/) (contrato de `admin` por campo), [`../../typescript/ts-plugin/`](../../typescript/ts-plugin/) (diferida: las refs siguen siendo `string` sin tipo branded).

## Contexto

Payload permite sustituir el renderer de un campo y añadir componentes antes/después del input mediante `admin.components`. FlexiCMS no porta componentes React: los componentes son Svelte referenciados por path y resueltos desde un `importMap.js` generado desde la configuración real.

La decisión de 2026-09-18 registrada en `../../fields/common/spec.md` R9 marcó `admin.components.*` como fuera de scope. Esa decisión quedó superada por la implementación del import map (commits `3110912`→`58f91eb`→`4156021`, seguimiento en `odd/tasks/custom-components-importmap.md`): hoy `Field`, `beforeInput` y `afterInput` están tipados, descubiertos y renderizados, y `templates/basic` los usa en `collections/products.ts`. Esta spec pasa a ser el contrato formal de los slots por campo: los tres implementados más `Cell`/`Label`/`Error`/`Description` (R8–R11, pendientes). `Filter`/`Diff`, los componentes de blocks/Lexical y los slots raíz siguen con sus dueños (ver R7).

Los slots raíz (`config.admin.components.*`) y los providers tienen specs propias (`../root-components/`, `../custom-providers/`). Esta spec no cubre reemplazos a nivel de Collection ni de Global.

## Requisitos

### R1 — Configuración, tipos y serialización

- **R1.1** `AdminField.components?: { Field?: string | false; beforeInput?: string | string[]; afterInput?: string | string[] }` está disponible en cualquier campo con `admin`. `Field: false` desactiva el render del campo en el formulario (paridad Payload). Evidencia: `packages/core/src/flexi/types.ts`.
- **R1.2** La misma forma se propaga a la representación cliente (`ClientAdminField`) y a la meta del form (`FormFieldMeta`). Evidencia: `packages/core/src/flexi/client-field.ts`, `packages/core/src/admin/form-meta.ts`.
- **R1.3** `toClientField` incluye `components` en su whitelist de props serializables: el Admin recibe paths, nunca hooks/access ni funciones. Evidencia: `packages/core/src/flexi/client-field.ts` (lista `components`).
- **R1.4** `Field` es una referencia singular (reemplazo). `beforeInput`/`afterInput` admiten una referencia o una lista ordenada; un string se trata como lista de un elemento.
- **R1.5** Los slots se leen desde `field.admin.components`, no desde una propiedad plana `field.components` en la config de usuario. En el renderer, `field.components` es la meta ya serializada.

### R2 — Referencias y normalización

- **R2.1** Una referencia es un path de proyecto (`"/src/custom-fields/CustomCheckbox.svelte"`) o un módulo/paquete; la forma `path#Export` admite exports nombrados para módulos no Svelte (`normalizeRef`).
- **R2.2** La clave canónica del import map es el path normalizado, o `path#Export` para exports nombrados; el default export se identifica con `default` internamente y no se escribe en la clave.
- **R2.3** Los componentes `.svelte` solo admiten default export: `"/src/x.svelte#Named"` es un error explícito.
- **R2.4** Una referencia vacía o inválida lanza un error que incluye su ubicación (`p. ej. products.priceInEUREnabled.admin.components.Field`). Evidencia: `packages/core/src/import-map/discover.ts` (prefijo `-> ${location}`) y `packages/core/scripts/generate-import-map.ts` (impresión del mensaje y la ubicación).
- **R2.5** No existe un registro manual de componentes de campo: el import map es la única fuente de resolución en runtime.

### R3 — Descubrimiento desde la configuración

- **R3.1** El descubrimiento recorre `config.collections[].fields` y `config.globals[].fields` (no folders de `src` arbitrarios) y lee los tres slots de R1 en cada campo.
- **R3.2** Recorre campos anidados de `fields`, `tabs[].fields` y `blocks[].fields`, además de los contenedores de layout (`row`/`collapsible`/`group`), de modo que un campo dentro de un `row` también se descubre. Evidencia: `packages/core/src/import-map/discover.ts` (`walkFields`).
- **R3.3** Dedup por clave canónica y orden determinista por clave. Una misma referencia usada en varios campos/slots produce una sola entrada.
- **R3.4** El descubrimiento de slots raíz (`config.admin.components`) pertenece a `../root-components/`; esta spec solo añade los slots de campo. Evidencia: `packages/core/src/import-map/discover.test.ts`.

### R4 — Generación e integración Astro/Vite

- **R4.1** El generador produce `importMap.js` como ESM válido: imports estáticos, alias deterministas `${base}_${índice}` y `export const importMap = { ... }` con claves canónicas. Evidencia: `packages/core/src/import-map/generate.ts`, `normalize.ts` (`aliasFor`), `types.ts` (`ImportMap`).
- **R4.2** El script `packages/core/scripts/generate-import-map.ts` carga `flexicms.config.ts` desde la raíz del proyecto, genera el contenido y **solo escribe si cambió** (`importMap.js updated` / `unchanged`).
- **R4.3** El plugin de Vite (`packages/core/src/import-map/vite-plugin.ts`) ejecuta la generación en `buildStart` (build sin dev server previo) y, en dev, vigila `flexicms.config.ts`, `src/collections` y `src/globals`: `change` regenera de inmediato, `add`/`unlink` usan debounce de 200 ms. Ignora cambios en `importMap.js` para evitar bucles.
- **R4.4** La resolución del script funciona tanto en el monorepo como en una app consumidora con `node_modules` (`@flexicms/core/scripts/generate-import-map`), con wrapper `cmd.exe /c npx tsx` en Windows.
- **R4.5** `templates/basic/importMap.js` es un artefacto real generado: incluye las tres refs de ejemplo (`BeforeInput.svelte`, `CustomCheckbox.svelte`, `AfterInput.svelte`) y la de `CreateAllVariants.svelte` del campo `join`.

### R5 — Renderizado en el Admin

- **R5.1** `FieldRenderer.svelte` resuelve `field.components.Field` a través de `importMap`. Si existe, se renderiza **en lugar de** `FieldWrapper` + el input estándar: no hay renderizado duplicado.
- **R5.2** `beforeInput` se renderiza antes del componente `Field` (o del input estándar si no hay `Field`); `afterInput` se renderiza después. Ambos respetan el orden de la lista.
- **R5.3** Los tres slots se aplican a los tipos que pasan por la rama de input estándar del renderer (datos, `array`, `blocks`, `join`, `upload`, etc.). Los contenedores de layout (`row`, `collapsible`, `tabs`, `group`) y `ui` tienen ramas propias y no aplican estos slots.
- **R5.4** Si una referencia no está en el import map no se resuelve a componente y no hay fallback a un registro manual. Si no hay `Field`, se conserva el renderer estándar.
- **R5.5** Sin custom components el renderizado es idéntico al estándar previo a esta feature. Evidencia: rama `{:else}` de `packages/astro/src/components/admin/FieldRenderer.svelte`.
- **R5.6** Con `components.Field === false`, `isFieldRenderable` devuelve `false`: el campo no se pinta en main/sidebar ni en contenedores anidados (tampoco crea un sidebar vacío) y el descubrimiento del import map ignora el valor `false`. Evidencia: `packages/core/src/admin/field-access.ts`, `packages/core/src/import-map/discover.ts`, `test/core/unit/field-access.unit.spec.ts`.

### R6 — Props y actualización del draft

- **R6.1** Los tres slots reciben el mismo contrato de props: `field`, `path`, `value`, `initialValue`, `data`, `initialData`, `sibling`, `errors`, `mode`, `id`, `disabled`, `draftsEnabled`, `flushDraft`, `onJoinRefresh` y `oninput`.
- **R6.2** `oninput(path, value)` es la vía de escritura: si `path` coincide con el campo propio, pasa por validación (incluida `liveValidate` y la validación de filas de `array`/`blocks`/`group`); si es otro path, usa el contexto `updateDraftPath` o `oninput` directo. Evidencia: `handleCustomInput` en `FieldRenderer.svelte`.
- **R6.3** El contrato es Svelte 5 (runes) y no expone hooks de React ni props de Payload (`clientField`, `useField`). Los componentes de ejemplo viven en `templates/basic/src/custom-fields/`.

### R7 — Límites del contrato

- **R7.1** Fuera de alcance (diferidos explícitamente): `Filter` (input del "Filter By" del List View) y `Diff` (Version Diff View); requieren specs/infra propia cuando se reabran.
- **R7.2** Fuera de alcance: `admin.components.Block`/`Label`/`images` de blocks, componentes de Lexical custom, slots raíz (`../root-components/`), providers (`../custom-providers/`) y custom views (spec futura).
- **R7.3** No se introduce un sistema de tipos branded para las refs: la validación ocurre en tiempo de generación del import map; `typescript/ts-plugin/` sigue diferida.

### R8 — `Cell` (List View)

Implementado en la Fase 5. La referencia documenta `Cell` con props propios de tabla (no los de Field); la adaptación FlexiCMS es SSR-first, como el listado existente.

- **R8.1** `components.Cell?: string` (referencia singular) en `AdminField.components`, propagado a `ClientAdminField` y a la meta de columnas del listado.
- **R8.2** El descubrimiento del import map lo lee en el mismo recorrido que los demás slots de campo; una misma ref dedup con el resto.
- **R8.3** En la tabla del List View, la celda del campo se resuelve desde `importMap`; sin `Cell` se conserva la celda estándar.
- **R8.4** Props adaptados de la referencia (sin React): `cellData` (valor de la celda), `rowData` (fila completa ya serializada al listado), `field`, `collectionSlug`, `link` (URL de edición del documento) y `columnIndex`.
- **R8.5** Se aplica a campos usados como columna (`defaultColumns` o resueltas); no a contenedores de layout ni a `ui`.
- **R8.6** Respeta el SSR-first del listado (sin flicker ni fetch inicial) y el filtrado/orden/paginación existentes.

### R9 — `Label` (Edit View)

Implementado en la Fase 6. **Decisión (Opción A):** `Field` sigue siendo reemplazo total; `Label`/`Error`/`Description` solo actúan en la rama estándar. Configurar `Field` + `Label` deja el `Label` sin efecto (el custom `Field` renderiza su propio entorno).

- **R9.1** `components.Label?: string` (singular), tipado y serializado como los demás slots.
- **R9.2** `FieldWrapper.svelte` lo resuelve desde `importMap` en lugar del label estándar cuando no hay `Field` custom.
- **R9.3** Props: `label` (texto ya resuelto con idioma/fallback), `required`, `htmlFor` (id del control del campo).
- **R9.4** Sin `Label` se conserva el label estándar; no hay render de ambos.

### R10 — `Error` (Edit View)

Implementado en la Fase 6. Misma decisión (Opción A): solo rama estándar.

- **R10.1** `components.Error?: string` (singular), tipado y serializado como los demás slots.
- **R10.2** `FieldWrapper.svelte` lo resuelve desde `importMap` cuando el campo tiene error de validación (`errors[path]` no vacío); sin `Error` se conserva el mensaje estándar.
- **R10.3** Props: `error` (mensaje o vacío), `path`, `field`.
- **R10.4** No muta el estado del form: es presentación del error que ya calculó la validación existente.

### R11 — `Description` (Edit View)

Implementado en la Fase 6. Misma decisión (Opción A): solo rama estándar.

- **R11.1** `components.Description?: string` (singular), tipado y serializado como los demás slots.
- **R11.2** `FieldWrapper.svelte` lo resuelve desde `importMap` en lugar del texto de `admin.description`; si ambos están configurados, el componente tiene precedencia (la referencia lo define como alternativa a la propiedad).
- **R11.3** Props de solo lectura para descripciones dinámicas: `field`, `path`, `value`, `data`, `sibling`, `mode`. Sin `oninput`.
- **R11.4** Sin `Description` se conserva el render actual del texto localizado (`admin.description`).

## Fuera de alcance

- `Filter` y `Diff`: diferidos explícitamente (R7.1); se contratan cuando exista la infra de filtrado por campo y la Version Diff View.
- Componentes React/JSX/TSX o `.astro` como targets del import map.
- Registro manual de componentes de campo (eliminado; `fieldComponentRegistry.ts` no existe).
- Reemplazos por tipo de campo específico (p. ej. solo `relationship`): los slots se aplican de forma uniforme en el renderer de campo.
- Reabrir la semántica de `Field` para que `Label`/`Error`/`Description` envuelvan al `Field` custom (Opción B descartada; ver Decisiones).

## Criterios de aceptación (Definition of Done)

- [x] R1: tipos y serialización de los tres slots (`packages/core/src/flexi/types.ts`, `client-field.ts`, `admin/form-meta.ts`; ODD T1).
- [x] R2: normalización canónica, `#Export` para módulos no Svelte y errores con ubicación (`packages/core/src/import-map/normalize.ts`, `discover.ts`; ODD T3).
- [x] R3: descubrimiento en colecciones, globals y campos anidados, dedup y orden determinista (`packages/core/src/import-map/discover.ts`; ODD T2/T5).
- [x] R4: `importMap.js` ESM determinista, write-if-changed, integración dev/build (`packages/core/src/import-map/generate.ts`, `vite-plugin.ts`, `packages/core/scripts/generate-import-map.ts`; ODD T6).
- [x] R5: `Field` reemplaza el input estándar y `beforeInput`/`afterInput` se insertan alrededor sin duplicar render (`packages/astro/src/components/admin/FieldRenderer.svelte`; ODD T4/T7).
- [x] R6: props compartidos y actualización del draft por `oninput`/`updateDraftPath` (`FieldRenderer.svelte`).
- [x] R7: alcance delimitado: `Filter`/`Diff` diferidos; blocks/Lexical, root-components y providers fuera; refs sin tipo branded.
- [x] Ejemplo consumidor real: `templates/basic/src/collections/products.ts` (`row` con los tres slots) y `templates/basic/src/custom-fields/`; `templates/basic/importMap.js` generado.
- [x] Convivencia con el registry eliminado: no queda `fieldComponentRegistry.ts` ni fallback manual (ODD T7).
- [x] R8: `Cell` tipado, descubierto y renderizado en la tabla del List View con props de tabla (`cellData`/`rowData`/`field`/`collectionSlug`/`link`/`columnIndex`), conservando la celda estándar sin configurar y el SSR-first. Evidencia: `packages/astro/src/components/admin/CollectionView.svelte`, meta de columnas en `packages/astro/src/pages/admin/c/[collection].astro` y `.../trash/index.astro` (Fase 5).
- [x] R9: `Label` resuelto en `FieldWrapper` con `label`/`required`/`htmlFor`, solo en la rama estándar (Opción A). Evidencia: `packages/astro/src/components/admin/FieldWrapper.svelte` (Fase 6).
- [x] R10: `Error` resuelto en `FieldWrapper` con `error`/`path`/`field`, solo con error activo y sin mutar el estado del form (Fase 6).
- [x] R11: `Description` resuelto en `FieldWrapper` con precedencia sobre `admin.description`, props de solo lectura (`field`/`path`/`value`/`data`/`sibling`/`mode`; Fase 6).
- [x] Ejemplo consumidor ampliado en `templates/basic` con `Cell` (columna `priceInEUR` del listado) y `Label`/`Error`/`Description` (form), cuatro componentes en `src/custom-fields/` e `importMap.js` regenerado (19 refs).
- [x] Tests SSR de los cuatro slots nuevos: celda custom en el listado y reemplazos en `FieldWrapper` con fallback estándar. Evidencia: `test/astro/ssr/field-components.spec.ts`.
- [x] Test SSR específico que asserts que `Field` sustituye al input y que `beforeInput`/`afterInput` renderizan en orden (ODD T8). Evidencia: `test/astro/ssr/field-components.spec.ts` y `test/core/unit/field-components-discover.unit.spec.ts` (descubrimiento ejecutable; el test bajo `packages/core/src/import-map/discover.test.ts` no lo corre ningún script).
- [x] QA visual en navegador del ejemplo activo de `templates/basic` (2026-12-26): celda custom `priceInEUR` en `/admin/c/products` (`10,00 €`/`24,99 €`/`24,00 €`/`—`, `data-field`/`data-link`/`tabular-nums`), `Label`/`Description`/`Error` custom en el form de `439f01bf…` (`Price (EUR cents)`, `Descripción custom: 1000 ¢ en priceInEUR` reactiva, error `⚠ El importe no puede ser negativo.` al publicar `-5`) y `Field` custom `CustomCheckbox` en `variants` (`[x] CUSTOM CHECKBOX` sustituyendo el checkbox estándar). `beforeInput`/`afterInput` quedan verificados por SSR (`test/astro/ssr/field-components.spec.ts`) porque el ejemplo de `products` los desactivó en `aff85fe`.

## Decisiones

- Se crea esta spec **después** de la implementación para reconciliar `specs/` con el código: el contrato ejecutado vivía en `odd/tasks/custom-components-importmap.md`, y `fields/common` R9 seguía marcando los slots como fuera de scope.
- `Field` es un reemplazo total del renderer de campo: no intenta conservar `FieldWrapper` ni el input estándar. `beforeInput`/`afterInput` envuelven el resultado (custom o estándar) y no sustituyen nada.
- **Opción A (decidida 2026-12-14):** `Label`/`Error`/`Description` solo actúan en la rama estándar (dentro de `FieldWrapper`). Configurar `Field` deja esos tres slots sin efecto, sin warnings ni reestructura del renderer. La Opción B (envolver el `Field` custom con `FieldWrapper`) se descarta para no romper el contrato ya implementado; es la misma orientación que sugiere la referencia ("instead of replacing the entire Field, replace only specific parts").
- `Cell` tiene props de tabla, no los de Field: la referencia ya los separa, y el listado de FlexiCMS es SSR-first, así que el componente se renderiza en servidor sin fetch inicial.
- Los paths se resuelven desde el import map generado, no desde un registro global mutable: dedup y alias deterministas hacen el artefacto versionable.
- `FieldWrapper` usa snippets de Svelte 5 para el contenido del campo (`children?: Snippet` + `{@render children?.()}`) porque Svelte prohíbe mezclar `<slot>` con `{@render}`; el orden de los slots y el contrato de `Field` no cambian.
- La compatibilidad con Svelte 5 es por construcción (componentes Svelte con runes); no se portan las APIs de React de Payload.
- `templates/basic` mantiene un campo `join` con `beforeInput` (`CreateAllVariants.svelte`) como segundo ejemplo de inserción sin reemplazo de `Field`.
