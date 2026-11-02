# Plan Collection Hooks — FlexiCMS

- **Última actualización:** 2026-09-27
- **Estado:** implementado y verificado. Ver `../overview/`, `../context/` y `../../access-control/`.
- **Referencia:** `../../../docs/hooks/collections.md`
- **Depende de:** `../overview/`, `../context/`, `../../access-control/`

## Estado actual

- `Collection` expone el contrato completo de hooks (`CollectionHooks`, incluidos auth hooks y `afterError`) en `src/lib/flexi/types.ts`.
- El lifecycle se ejecuta en la capa común de operaciones (`src/lib/local-api/operations.ts`); las rutas REST delegan en ella, por lo que REST y Local API disparan los mismos hooks.
- Access control conserva precedencia: los hooks no pueden eludir `access` ni campos protegidos.
- Los hooks de auth están conectados en `login`, `logout`, `refresh-token`, `me` y `forgot-password`.
- Verificación: `scripts/collection-hooks-test.ts` y `test/astro/integration/auth-hooks.int.spec.ts`.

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

1. Hooks single-document create/update/read/delete. ✔
2. Bulk update/delete y semántica por documento. ✔
3. `afterError` en la capa de errores. ✔
4. Hooks de auth en las rutas de autenticación. ✔
5. Integración con Admin mediante la misma capa. ✔
6. Tests de regresión de access. ✔
