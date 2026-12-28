# Tasks Plugin Stripe — FlexiCMS

- **Estado:** completado y verificado; paridad literal con Payload 3.x implementada.

## Fase 1 — Contrato y tipos Payload

- [x] Reescribir `spec.md`/`plan.md`/`tasks.md` con paridad literal frente a Payload 3.x y adaptaciones FlexiCMS.
- [x] Definir `StripePluginConfig`, `SanitizedStripePluginConfig`, `StripeWebhookHandler(s)`, `FieldSyncConfig`, `SyncConfig`, `StripeRESTAccess`, `StripeRESTConfig`, `StripeProxy` en `src/types.ts`.
- [x] Exportar `./types` y ajustar `package.json` (dependencias, exports, script Vitest).

## Fase 2 — REST y proxy

- [x] Portar `sanitizeStripeRESTConfig` con error exacto, dedupe/freeze y rechazo de `rest: true`.
- [x] Portar `stripeProxy` con resolución dot-notation/bind, mensajes de error y resultados `200`/`404`.
- [x] Portar `routes/rest.ts`: parseo estilo `addDataAndFileToRequest`, 401 anónimo, access custom o admin por defecto vía FlexiCMS, 403/400/500/200 y `{ message }`.
- [x] Registrar endpoints `/stripe/webhooks` siempre y `/stripe/rest` solo con `rest` sanitizado en `index.ts`.
- [x] Corregir middleware Astro para no rechazar config custom endpoints (`/api/stripe/*`) como `Unknown collection`.

## Fase 3 — Webhooks

- [x] Portar `routes/webhooks.ts`: secreto top-level, `req.text()`, firma, `400 { received: true }`, respuesta inmediata y dispatch async con `waitUntil` opcional.
- [x] Portar `webhooks/index.ts`, `handleCreatedOrUpdated.ts` y `handleDeleted.ts` (`stripeResourceTypeSingular`, nested skip, auth por email, password random + `passwordConfirm`, `disableVerificationEmail`).
- [x] Verificar callbacks tipo función y tipo mapa con args `{ config, event, flexicms, pluginConfig, req, stripe }`.

## Fase 4 — Sync y Admin

- [x] Portar `deepen`/`getSyncedFields` con `setOwnProperty`, solo `__proto__` prohibido y lectura own top-level.
- [x] Portar `getFields`: `stripeID`, `skipSync`, `docUrl` con `admin.link` Svelte y access `create`/`update` falsos.
- [x] Portar `createNewInStripe`, `syncExistingWithStripe`, `deleteFromStripe` con shortcut `NODE_ENV === 'test'`, `skipSync`, `APIError` y composición al final de hooks.

## Fase 5 — Tests y cierre

- [x] Migrar tests a Vitest en `packages/plugin-stripe/tests/` cubriendo REST, webhooks, proxy, sync, deepen, campos/Admin y secretos (`pnpm test:plugin-stripe`, 35/35).
- [x] Ajustar template (`stripePlugin({ stripeSecretKey })`) y README del plugin a la API literal.
- [x] Pasar `pnpm test:plugin-stripe`, typecheck de paquete/astro/template, suite de middleware/plugins y build del template; documentar que la suite central completa depende de servicios live y tiene fallos ajenos preexistentes.
- [x] Actualizar DoD, planes, tareas y `specs/README.md` con evidencia.
