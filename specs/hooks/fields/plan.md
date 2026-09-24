# Plan Field Hooks — FlexiCMS

- **Estado:** implementado y verificado. Ver `tasks.md` y `spec.md`.
- **Referencia:** `../../../docs/hooks/fields.md`
- **Depende de:** `../overview/`, `../context/`, `../../fields/common/`, `../../access-control/`

## Estado actual

- `FieldHooks` ya existe en `src/lib/flexi/types.ts`.
- Los campos planos, `array`, `group` y `blocks` tienen renderizado/validación parcial o implementada.
- No hay ejecución de hooks durante create/update/read.
- `siblingData` ya tiene contrato forward en access control.

## Enfoque

1. Completar tipos de argumentos según `docs/hooks/fields.md` (sin `beforeRead`, con `beforeDuplicate`).
2. Crear un recorrido común de fields que respete paths y contenedores.
3. Ejecutar hooks por campo en las fases correspondientes.
4. Reutilizarlo para campos planos y anidados.
5. Mantener access/hidden/writeProtected como restricciones server-side.

## Riesgos

- El orden padre/hijo en contenedores debe ser determinista.
- `afterRead` opera sobre datos de salida y no debe reintroducir campos protegidos.
- Array/blocks necesitan el sibling data de cada fila, no el objeto raíz.
- Los hooks de presentación (`ui`) no deberían generar persistencia accidental.

## Orden sugerido

1. Campos planos.
2. `group` y `array`.
3. `blocks`.
4. `row`, `tabs`, `collapsible` cuando sean operativos.
5. Tests de transformación y access.
