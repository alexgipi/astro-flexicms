# Plan Collection Hooks — FlexiCMS

- **Estado:** no implementado.
- **Referencia:** `../../../docs/hooks/collections.md`
- **Depende de:** `../overview/`, `../context/`, `../../access-control/`

## Estado actual

- `Collection` no expone todavía un contrato completo de hooks ejecutables.
- Las operaciones REST están en `src/pages/api/[col].ts` y `[id].ts`.
- Access control ya existe server-side y debe conservar precedencia.
- No existe una capa común de operaciones donde insertar el lifecycle.

## Enfoque

1. Añadir `CollectionHooks` a los tipos de configuración (incluyendo auth hooks y `afterError`).
2. Implementar create/update/read/delete en la capa común.
3. Conectar rutas REST de lista, ID y bulk.
4. Definir semántica explícita para `data`, `doc`, `originalDoc` y `previousDoc`.
5. Conectar hooks de auth en `login`, `logout`, `refresh-token`, `me` y `forgot-password`.
6. Cubrir operaciones con y sin hooks.

## Decisiones

- `data` en update puede ser delta parcial.
- `originalDoc` contiene el documento previo.
- `afterChange` observa el documento persistido.
- Los hooks de delete no transforman el documento.
- Los hooks no pueden eludir access ni campos protegidos.

## Riesgos

- Bulk operations pueden ejecutar hooks por documento o una sola vez; hay que fijar la semántica antes de implementar.
- `afterChange` puede provocar loops si actualiza el mismo documento.
- Mover lógica desde rutas a operaciones puede revelar regresiones de validación o errores.

## Orden sugerido

1. Hooks single-document create/update/read/delete.
2. Bulk update/delete y semántica por documento.
3. `afterError` en la capa de errores.
4. Hooks de auth en las rutas de autenticación.
5. Integración con Admin mediante la misma capa.
6. Tests de regresión de access.
