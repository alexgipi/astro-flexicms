# Tasks Field Hooks — FlexiCMS

- **Estado:** completado.

## Fase 1 — Contrato

- [x] Completar `FieldHookArgs` con `collection`, `global`, `field`, `path`, `schemaPath`, `previousValue`, `previousDoc`, `findMany`, `overrideAccess`, `previousSiblingDoc`, `siblingDocWithLocales` y `siblingFields`.
- [x] `FieldHooks`: mantener `afterRead`, añadir `beforeDuplicate`, sin `beforeRead`.
- [x] Tipar `siblingData` como contenedor directo.
- [x] Reexportar los tipos públicos.

## Fase 2 — Campos planos

- [x] Ejecutar `beforeValidate`.
- [x] Ejecutar `beforeChange` antes de la validación del campo.
- [x] Ejecutar validación del campo.
- [x] Ejecutar `afterChange` tras persistencia.
- [x] Ejecutar `afterRead` en salida.
- [x] Ejecutar `beforeDuplicate` en la operación duplicate.
- [x] Exponer `previousValue` correctamente.

## Fase 3 — Campos anidados

- [x] Recorrer `group` conservando paths.
- [x] Recorrer filas de `array` con sibling data de la fila.
- [x] Recorrer `blocks` con `blockType` disponible.
- [x] Preparar el recorrido para `row`, `tabs` y `collapsible`.
- [x] Definir orden de hooks padre e hijo.

## Fase 4 — Seguridad

- [x] Ejecutar hooks únicamente server-side.
- [x] Mantener `access`, `hidden` y `writeProtected` como restricciones.
- [x] No serializar hooks al Admin.
- [x] No permitir que `afterRead` reintroduzca campos excluidos.

## Fase 5 — Verificación

- [x] Test de transformación de un campo text/date.
- [x] Test de `previousValue`.
- [x] Test dentro de group.
- [x] Test dentro de array.
- [x] Test dentro de blocks.
- [x] Test de campo con access denegado.
- [x] `pnpm typecheck` y `pnpm build`.