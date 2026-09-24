# Tasks Hooks Overview — FlexiCMS

- **Estado:** completado.
- **Evidencias:** `scripts/hooks-overview-test.ts` (26 ✓), `scripts/context-test.ts` (28 ✓), `pnpm typecheck`, `pnpm build`.

## Fase 1 — Contrato común

- [x] Definir tipos comunes de hook y operación (`Ho`**ok**`Function`, `HookOperationName`, `AuthOperationName` en `src/lib/flexi/context.ts`; `CollectionHooks`, `GlobalHooks`, `CollectionHookArgs`, `CollectionAuthHookArgs` en `src/lib/flexi/types.ts`).
- [x] Definir el orden de lifecycle para create, read, update y delete (spec.md R3).
- [x] Definir el orden de los hooks de auth y del root `afterError` (spec.md R3/R7; orden de auth en `src/lib/auth/operations.ts`).
- [x] Documentar reglas de retorno por fase (spec.md R2).
- [x] Confirmar `req.flexicms` como instancia global (`buildHookRequest`, tests de `context-test.ts`).

## Fase 2 — Ejecutor

- [x] Crear ejecutor secuencial para arrays de hooks (`runHooks` en `src/lib/hooks/context.ts`).
- [x] Esperar correctamente hooks async (`await` en el loop, `runTransformHooks`).
- [x] Propagar errores sin continuar fases posteriores.
- [x] Aislar el contexto por operación (`createHookContext`, sin herencia implícita).
- [x] Garantizar que hooks y funciones no se serializan al cliente (`toClientField` los omite).

## Fase 3 — Integración

- [x] Integrar el ejecutor en la capa común de operaciones REST (rutas y `auth/operations.ts` usan `handleRestError` + `runHooks`/`runTransformHooks`; el ciclo completo de colecciones/globals se integra en `../collections` y `../globals`).
- [x] Ejecutar access antes de revelar o persistir datos (comportamiento existente, intacto).
- [x] Integrar el root `afterError` en la capa de errores REST (`src/lib/api/after-error.ts`, puede transformar resultado/status).
- [x] Integrar los hooks de auth en `login`, `logout`, `refresh-token`, `me` y `forgot-password`: `beforeLogin`/`afterLogin`/`afterLogout`/`afterRefresh`/`afterMe`/`afterForgotPassword` (ver `../collections/tasks.md`).
- [x] Mantener el formato REST `{ errors: [{ message }] }` (parity con `respondDbError`, mismo body y status).
- [x] Evitar regresiones en colecciones y globals sin hooks (typecheck + build OK; sin hooks el flujo queda intacto).

## Fase 4 — Verificación

- [x] Test de orden de hooks.
- [x] Test de hooks async.
- [x] Test de transformación de datos.
- [x] Test de error y cancelación.
- [x] Test de aislamiento de contexto entre requests.
- [x] `pnpm typecheck`.
- [x] `pnpm build`.

## Pendiente (specs posteriores)

- Integrar la vida útil completa de hooks de colecciones/globals/fields (`../collections`, `../globals`, `../fields`).
- Hooks `refresh`/`me` de autorreemplazo del flujo (tipos declarados; ejecución diferida a `../collections`).
