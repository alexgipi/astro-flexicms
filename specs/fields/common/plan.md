# Plan Fields (Common) — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-18
- **Estado:** modelo de campos plano (`CollectionField`); sin unión discriminada, sanitize, serialización ni renderizador de campos en el Admin. **Specs per-field creadas** para los 23 tipos documentados (ver `spec.md` R10).

## Estado actual (implementado)

- `FieldType` y `CollectionField` planas en `src/lib/flexi/types.ts` (`name, type, label, required, relationTo, hasMany, unique, index, maxDepth`). Sin `validate`, `defaultValue`, `admin`, `hooks`, `access`.
- Tipos actuales: `text, textarea, slug, image, boolean, number, datetime, relation`.
- BD postgres: `columnType` en `src/lib/db/postgres.ts` — `text`/`textarea`/`slug`/`image` → `TEXT`, `boolean` → `BOOLEAN`, `number` → `DOUBLE PRECISION`, `datetime` → `TIMESTAMPTZ`, `relation` → `TEXT` o `JSONB` si `hasMany`.
- BD mongo: `fieldBsonType` en `src/lib/db/mongo.ts` — `string`/`bool`/`double`/`date`, `relation` tratada aparte.
- Casting: `castValue`/`emptyValue` en `src/lib/casting.ts` cubren los 8 tipos actuales.
- Validación de config: `validateConfig` en `src/lib/flexi/config-helpers.ts` (`relationTo` requerido en `relation`, `maxDepth >= 0`, no mixturas de props de relación en otros tipos).
- Admin: `Dashboard.svelte` renderiza inputs hardcodeados por tipo (text/textarea/checkbox/datetime-local/IDs separados por coma). Solo hay vista de edición para globals; las colecciones solo listan + crean con un campo `title`.
- Referencias a los nombres antiguos: `populate.ts` (filtra `relation`), `nested-where.ts`, `collections.ts`, `casting.ts`, `Dashboard.svelte`, `flexicms.config.ts` y el ejemplo de `specs/queries/depth/spec.md`.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | Nombres antiguos (`image`, `relation`, `boolean`, `datetime`) en tipos, adaptadores, casting, admin y config | Renombrado | Todos los consumidores de `FieldType` |
| G2 | `CollectionField` plana; sin unión discriminada ni `FieldBase` común | R1 | Tipado, validación, adaptadores, DB |
| G3 | Sin `sanitizeFields` ni `toClientField`; la config pasa tal cual a Svelte | R3 | El Admin no puede renderizar opciones comunes |
| G4 | Sin serialización de funciones (`condition`/`validate`/`defaultValue`) | R3.3 | No hay UI reactiva |
| G5 | Sin vista de edición de documento por colección ni `FieldWrapper`/campos por tipo | R2/R4 | Bloquea condition y opciones admin |
| G6 | Sin store de form (`data`/`siblingData`) | R4 | Bloquea condition reactiva |
| G7 | Sin validate server ni capa de hooks/access | R5/R7 | Bloqueado por capa de operaciones + auth |

## Estudio complementario (2026-09-18)

- Se leyeron los 24 docs de `docs/fields/` y se crearon 22 carpetas de spec per-field (mapa en `spec.md` R10), siguiendo el formato de `text/` (spec/plan/tasks).
- El estado por campo (✅/⚠️/❌) está en cada plan.md per-field y en la tabla R10.
- **Prioridad acordada con el usuario:** `blocks` se implementa primero (roadmap propio con `richText` integrando bloques); los campos presentacionales (`group`/`tabs`/`row`/`collapsible`/`ui`) dependen de la Fase UI y son de bajo riesgo.
- **Custom components confirmado fuera de scope** (R9); cada spec lo refleja como dependencia no bloqueante.

## Enfoque de implementación (futuro)

- **G1**: renombrado mecánico. `upload` (antes `image`) mantiene el mapping actual (`TEXT`/`string`); `relationship` (antes `relation`) idéntico (`TEXT`/`JSONB`, `string`).
- **G2**: definir `FieldBase` + unión en `types.ts`; tipar `AdminField`; ajustar `config-helpers` (props `relationTo`/`hasMany`/`maxDepth` solo en `relationship`) y adaptadores para consumir la unión.
- **G3/G4**: módulo `src/lib/flexi/sanitize.ts` con `sanitizeFields`, `toClientField` y `serializeFunctions`; lo usan tanto la API como `src/pages/admin/index.astro` (que enviará fields ya serializados al Admin).
- **G5/G6**: vista de edición + `FieldWrapper`/campos por tipo + store de form en Svelte; `condition` se evalúa en el wrapper.
- **G7**: `validate` server se integra en create/update (junto a `casting`); hooks/access quedan documentados y bloqueados.

## Orden sugerido

1. Renombrado (G1).
2. Tipos (G2).
3. Sanitize + serialización (G3/G4).
4. UI: edit view + FieldWrapper + TextField + store (G5/G6) — habilita condition y opciones admin.
5. Validate server (G7 parcial).
6. Hooks/access (G7) — con capa de operaciones + auth.

## Riesgos

- El renombrado toca ejemplos de otras specs y `flexicms.config.ts`; verificar con una migración o push en dev que las tablas siguen siendo compatibles.
- `toClientField` es la frontera de seguridad: nunca enviar `hooks`/`access` ni funciones sin serializar al Admin.
- El cambio de `CollectionField` a unión afecta a `populate.ts`, `select.ts`, `nested-where.ts`, `collections.ts` y las rutas API; mantener la proyección de columnas intacta.