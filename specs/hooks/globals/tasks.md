# Tasks Global Hooks — FlexiCMS

- **Estado:** completado.

## Fase 1 — Tipos

- [x] Definir `GlobalHooks` en `src/lib/flexi/types.ts` (hecho en overview).
- [x] Añadir `hooks?` a `Global` (hecho en overview).
- [x] Reexportar tipos y excluir hooks de serialización cliente (al Admin solo se envían `slug` y `label`).
- [x] Añadir `args?` a `GlobalHookArgs` para `beforeOperation` (paridad con `CollectionHookArgs` y `docs/hooks/globals.md`).

## Fase 2 — Read

- [x] Ejecutar `beforeOperation` en GET.
- [x] Ejecutar `beforeRead` antes de la salida final (antes de populate y del strip de campos ocultos).
- [x] Ejecutar `afterRead` antes de responder (después de `stripFieldAccess`, `findMany: false`).
- [x] Propagar `global`, `req`, `context` y `operation`.

## Fase 3 — Update

- [x] Ejecutar `beforeOperation` en POST.
- [x] Ejecutar `beforeValidate` antes de la validación server-side (`originalDoc` cuando el doc existe).
- [x] Ejecutar `beforeChange` después de validar y antes de persistir (`originalDoc` cuando el doc existe).
- [x] Ejecutar `afterChange` con `doc` y `previousDoc` (transforma `doc` para la respuesta, sin reescribir la BD).
- [x] Mantener el upsert actual cuando no existan hooks (update → create; sin `originalDoc`/`previousDoc` en el primer write).

## Fase 4 — Verificación

- [x] Test de transformación en lectura.
- [x] Test de transformación antes de persistir.
- [x] Test de contexto compartido.
- [x] Test de access antes de los hooks.
- [x] Test de error sin actualización parcial.
- [x] `pnpm typecheck` y `pnpm build`.

Evidencia: `scripts/global-hooks-test.ts` (33 ✓). Suites existentes intactas: `collection-hooks-test.ts` (37 ✓), `auth-hooks-test.ts` (10 ✓), `hooks-overview-test.ts` (26 ✓), `context-test.ts` (28 ✓).