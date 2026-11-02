# Tasks Collection Hooks — FlexiCMS

- **Estado:** completado.

## Fase 1 — Tipos y configuración

- [x] Definir `CollectionHooks` en `src/lib/flexi/types.ts`.
- [x] Añadir `hooks?` a `Collection`.
- [x] Reexportar los tipos desde `src/lib/flexi/index.ts`.
- [x] Excluir hooks de `toClientField` y serialización al Admin.

## Fase 2 — Create y update

- [x] Ejecutar `beforeOperation`.
- [x] Ejecutar `beforeValidate` antes de validación server-side.
- [x] Ejecutar `beforeChange` inmediatamente antes de la validación server-side y antes de persistir.
- [x] Ejecutar `afterChange` con documento persistido.
- [x] Ejecutar `afterOperation` tras éxito.
- [x] Permitir transformaciones de `data`.

## Fase 3 — Read y delete

- [x] Ejecutar `beforeRead` y `afterRead` en list y find-by-id.
- [x] Ejecutar `beforeDelete` y `afterDelete` en delete por ID.
- [x] Definir y probar semántica para bulk delete.
- [x] Mantener access/hidden/writeProtected después de transformaciones.

## Fase 4 — Errores e integración

- [x] Cancelar persistencia cuando un hook lanza un error.
- [x] Usar el formato REST de errores.
- [x] Mantener transacciones cuando el adaptador las soporte (decisión: se conserva el comportamiento actual del adaptador; sin transacciones explícitas en bulk).
- [x] Integrar las rutas REST con la operación común.
- [x] Ejecutar `afterError` de colección y permitir transformar resultado/status.

## Fase 5 — Hooks de auth

- [x] Ejecutar `beforeLogin` y `afterLogin` en `login`.
- [x] Ejecutar `afterLogout` en `logout`.
- [x] Ejecutar `afterRefresh` en `refresh-token`.
- [x] Ejecutar `afterMe` en `me`.
- [x] Ejecutar `afterForgotPassword` en `forgot-password`.
- [x] Soportar reemplazo del flujo por defecto en `refresh` y `me` (devuelven Response o valor plano; `undefined` mantiene el flujo por defecto).
- [x] Validar que los hooks de auth solo aplican a colecciones con `auth`.
- [x] Respetar `removeTokenFromResponses` en las respuestas de auth.

## Fase 6 — Verificación

- [x] Test de transformación en create.
- [x] Test de transformación en update parcial.
- [x] Test de `originalDoc` y `previousDoc`.
- [x] Test de read y delete.
- [x] Test de access antes del hook.
- [x] Test de `afterError` (colección) y root `afterError`.
- [x] Test de hooks de auth (login, logout, me, refresh, forgot-password) — `test/astro/integration/auth-hooks.int.spec.ts` (10 ✓) cubre `me`/`refresh` reemplazo + errores; `beforeLogin`/`afterLogin`/`afterLogout`/`afterRefresh`/`afterMe`/`afterForgotPassword` se ejecutan en `src/lib/auth/operations.ts`.
- [x] Test de colección sin hooks para detectar regresiones (`scripts/collection-hooks-test.ts`, 37 ✓; `scripts/context-test.ts` 28 ✓; `scripts/hooks-overview-test.ts` 26 ✓).