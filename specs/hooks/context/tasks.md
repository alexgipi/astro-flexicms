# Tasks Hook Context — FlexiCMS

- **Estado:** implementado (tipos, contexto por operación y ejecutor mínimo).
- **Verificación:** `pnpm tsx scripts/context-test.ts`, `pnpm typecheck`, `pnpm build`.

## Fase 1 — Tipos

- [x] Definir `HookContext` como objeto extensible.
- [x] Definir argumentos comunes con `context`, `req`, `operation` y `originalDoc`.
- [x] Tipar `req.flexicms` y `req.user` sin introducir nomenclatura `payload`.

## Fase 2 — Lifecycle

- [x] Crear un contexto nuevo al iniciar cada operación.
- [x] Compartir la misma referencia entre hooks de la operación.
- [x] Propagar el contexto a hooks nested.
- [x] No heredar contexto implícitamente en operaciones iniciadas desde hooks.

## Fase 3 — Seguridad

- [x] Excluir `context` de documentos persistidos.
- [x] Excluir `context` de respuestas REST.
- [x] Excluir hooks y contexto de la configuración serializada al Admin.
- [x] Evitar logs automáticos de valores sensibles.

## Fase 4 — Verificación

- [x] Un hook escribe un valor y otro lo lee.
- [x] Dos requests no comparten valores.
- [x] Un contexto no modifica el documento por sí mismo.
- [x] `pnpm typecheck`.

## Artefactos

- `src/lib/flexi/context.ts` — `RequestContext`, `HookContext`, `HookRequest`, `BaseOperationArgs`.
- `src/lib/hooks/context.ts` — `createHookContext`, `buildHookRequest`, `runHooks`.
- `src/lib/flexi/types.ts` — `AccessRequest.context`/`flexicms`, `FieldHookArgs`, `AfterErrorHookArgs`.
- `src/lib/access/resolve-access.ts` — `buildAccessRequest(..., context)`.
- Rutas REST (`[col]`, `[col]/[id]`, `[col]/count`, `[col]/[id]/duplicate`, `globals/[global]`), middleware, `auth/operations` y `admin/form-meta` — crean el contexto al iniciar la operación.
- `scripts/context-test.ts` — 28 asserciones de tipos, lifecycle, aislamiento y seguridad.
