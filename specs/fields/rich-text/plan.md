# Plan RichText Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-30
- **Estado:** editor y persistencia implementados de punta a punta (Admin → Local API → JSONB) y formato de documento fijado en R2. Quedan la validación del documento, MongoDB, la integración con `blocks` y el render fuera del Admin.
- **Prerrequisito:** infraestructura común ✅ + `blocks` ✅ — `blocks` es el ⭐ priorizado del usuario y es la dependencia que abre R6.

## Estado actual (implementado)

- **Formato (R2)**: `RichTextDoc` en `packages/richtext/src/doc.ts` (exportado por `@flexicms/richtext/server`), con `isRichTextDoc`, `isEmptyDoc`, `docToPlainText` y `plainTextToDoc`. El vacío se persiste como `null`.
- **Vocabulario (R2.3)**: verificado contra el schema real que monta el editor: `StarterKit` con `heading: false` + los nodos `h1`…`h6` del paquete. Los títulos son nodos, no `heading` + `attrs.level`.
- **Persistencia (R3)**: JSONB en `packages/db/src/postgres.ts`; `castValue` pasa el valor tal cual y `emptyValue` es `null` (`src/lib/casting.ts`). Ninguna capa intermedia lo transforma.
- **Editor (R5)**: `RichTextEditor.svelte` (Tiptap sobre Svelte 5) con toolbar configurable, menú flotante y `DragHandle`; `RichTextField.svelte` normaliza a `null` y avisa por `oninput`; `FieldRenderer` monta el campo y conecta el draft de `DocForm`, de donde sale el PATCH.
- **Pruebas**: `packages/richtext/src/doc.test.ts` (16) + toolbar, `test/astro/ssr/richtext-field-check.spec.ts` (cableado del campo) y `test/core/unit/richtext-field-local-api.unit.spec.ts` (ida y vuelta por la Local API). `pnpm test:richtext` encadena los checks de la app y la suite del paquete.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| ~~G1~~ | ~~No existe `RichTextField` en la unión~~ | R1 | **Cerrada** (2026-09-27) |
| ~~G2~~ | ~~Sin formato de documento JSON definido~~ | R2 | **Cerrada** (2026-09-30) |
| ~~G3~~ | ~~Sin editor en el Admin~~ | R5 | **Cerrada** (2026-09-30) |
| G4 | Sin validación del documento: `validation.ts` devuelve `true` y `required` no se aplica | R4 | Datos |
| G5 | MongoDB sin caso `richText` en su adapter | R3.4 | Adaptadores |
| G6 | Sin integración con bloques (`blocks` ya está implementado: es la única dependencia que queda por aprovechar) | R6 | Feature core |
| G7 | Sin `editor.features` ni render del documento fuera del Admin | R5.6 | UX |

## Enfoque de implementación

- **G4**: validar en servidor la forma mínima del documento (`type: 'doc'` y nodos conocidos) antes de persistir, y aplicar `required` sobre el `null` normalizado de R2.2. El cliente ya normaliza; la validación evita que un cliente arbitrario (API, import) cuele una string.
- **G5**: replicar el caso de `array`/`blocks` en `packages/db/src/mongo.ts` (objeto nativo, sin transformación) y cubrirlo con el mismo script de la Local API.
- **G6**: nodo de bloque embebido que reutiliza el shape y el editor de `blocks` del Admin, en lugar de duplicar el render.
- **G7**: `editor.features` decide qué extensiones entran en el schema; como el schema *es* el formato (R2.4), solo puede añadir nodos, nunca renombrar los de R2.3 sin migración.

## Orden sugerido

1. Validación del documento + `required` (G4) — cierra el hueco de datos más barato.
2. MongoDB (G5) — paridad de adaptadores.
3. Integración con `blocks` (G6).
4. `editor.features` y render público (G7).

## Verificación

- `pnpm test:richtext` — checks de la app (cableado + Local API) y suite de `@flexicms/richtext`.
- `pnpm --filter @flexicms/richtext typecheck` y `pnpm typecheck`.
- `test/astro/ssr/richtext-field-check.spec.ts` compila el componente en cliente y SSR, y comprueba el cableado completo: `getJSON()` → `oninput` → `emit` → draft.
- `test/core/unit/richtext-field-local-api.unit.spec.ts` comprueba create/find/update con `MemoryDatabase`, incluido el `null` y el JSON plano que espera JSONB.

## Riesgos

- **El schema es el formato**: cambiar una extensión toca datos ya guardados. De ahí la cláusula de estabilidad (R2.4) y el snapshot de vocabulario de R2.3.
- Los bloques dentro del rich text duplicarían render si no se reutiliza el componente de `blocks` (G6).
- Validar el documento contra el schema del editor en el servidor implica duplicar la lista de nodos o extraerla a un módulo compartido; si se hace mal, Admin y servidor aceptan documentos distintos.
