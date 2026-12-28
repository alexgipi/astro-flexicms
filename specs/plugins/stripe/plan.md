# Plan Plugin Stripe — FlexiCMS

- **Última actualización:** 2026-12-27
- **Estado:** completado y verificado; paridad literal con Payload 3.x implementada.
- **Referencia:** `spec.md`; docs locales `../../../docs/plugins/stripe.mdx`; Payload 3.x source `https://github.com/payloadcms/payload/tree/3.x/packages/plugin-stripe`.
- **Depende de:** `../spec.md`, contrato de custom endpoints y tipos `FlexiCmsRequest`.

## Estado actual

Paridad literal implementada y verificada en `packages/plugin-stripe` con estructura espejo de Payload 3.x: `types.ts`, `stripeClient.ts`, `utilities/{deepen,sanitizeStripeRESTConfig,stripeProxy,logging}.ts`, `fields/getFields.ts`, `hooks/{createNewInStripe,syncExistingWithStripe,deleteFromStripe}.ts`, `routes/{rest,webhooks}.ts`, `webhooks/{index,handleCreatedOrUpdated,handleDeleted}.ts`, `index.ts` y `exports/types.ts`. El middleware de Astro ahora deja pasar config custom endpoints (`/api/stripe/*`) antes del 404 `Unknown collection` y el template usa `stripePlugin({ stripeSecretKey })`.

Evidencia: `packages/plugin-stripe/tests/{config,rest,webhooks,sync}.test.ts` (35/35), `test/astro/ssr/globals-api-middleware.spec.ts` (3/3), `pnpm --filter @flexicms/plugin-stripe typecheck`, `pnpm --filter @flexicms/astro typecheck`, `pnpm --filter flexicms-basic typecheck`, `pnpm --dir templates/basic build`; suite central `pnpm test` 993 passed con fallos ajenos (19 MongoDB live sin servicio y upload-field preexistente).

## Brechas detectadas frente a la implementación anterior

La implementación anterior de `packages/plugin-stripe` era una variante propia de FlexiCMS, no paridad con Payload. Brechas principales detectadas frente a Payload 3.x:

- Opciones distintas: `enabled`, `webhooks: { endpointSecret, handlers }`, `rest.access` obligatorio, `path` overrides y endpoint extra `/stripe/hello` que Payload no tiene.
- `stripeWebhooksEndpointSecret` y `webhooks` (función o mapa de handlers por `event.type`) no seguían el contrato de Payload.
- El endpoint de webhooks se registraba condicionalmente; Payload lo registra siempre y devuelve `200 { received: true }` sin secreto/firma.
- Los webhooks se ejecutaban awaited; Payload responde antes y ejecuta handlers/sync en async con `waitUntil` opcional de `@vercel/functions`.
- El REST devolvía 403 a anónimos y exigía `access`; Payload devuelve 401 anónimo, usa `canAccessAdmin` por defecto, devuelve `{ message: 'Invalid request' }`/`Forbidden`/`Unauthorized` y deja pasar el status del proxy (incluido 404 de error Stripe).
- `stripeProxy` devolvía 400/502 sanitizado y bloqueaba request options; Payload devuelve `{ status: 404, message: 'A Stripe API error has occurred: ...' }` y lanza errores concretos para validación.
- Sync: no existía `stripeResourceTypeSingular`; se usaban hooks `beforeChange`/`afterChange`/duplicate y validaciones propias; Payload usa `beforeValidate: createNewInStripe`, `beforeChange: syncExistingWithStripe`, `afterDelete: deleteFromStripe`, flags `skipSync`, `stripeID` y `docUrl`.
- `deepen`/`getSyncedFields` propios con traversal de paths no coincidían con el port de Payload (own top-level + dot notation + solo `__proto__` rechazado).
- Faltaban subpath `./types` y nombres de tipos de Payload (`StripePluginConfig`, `SyncConfig`, etc.).
- El middleware de Astro podía rechazar `/api/stripe/*` como `Unknown collection` antes de llegar al custom endpoint de config.
- Los tests de paquete usaban runners ad-hoc (`tsx` + `console.log`), no Vitest.

## Enfoque

1. Reemplazar el paquete por una estructura espejo de Payload: `types.ts`, `utilities/{deepen,sanitizeStripeRESTConfig,stripeProxy}.ts`, `fields/getFields.ts`, `hooks/{createNewInStripe,syncExistingWithStripe,deleteFromStripe}.ts`, `routes/{rest,webhooks}.ts`, `webhooks/{index,handleCreatedOrUpdated,handleDeleted}.ts`, `index.ts`, `exports/types.ts`.
2. Mantener un helper interno de cliente Stripe (`apiVersion: '2022-08-01'`, `appInfo`) con seam de tests offline mediante mock de módulo/inyección, sin cambiar la API pública.
3. Adaptar únicamente nomenclatura/plataforma: `req.flexicms`, `APIError` de FlexiCMS, `canAccessAdmin` vía `resolveAccess`, link Admin con `admin.link` Svelte y logs con consola.
4. Corregir el middleware para permitir config custom endpoints (`matchCustomPath`) antes del 404 `Unknown collection`, manteniendo intacto el rechazo de slugs desconocidos.
5. Migrar/ampliar tests a Vitest en `packages/plugin-stripe/tests/` y correr typecheck de paquete/raíz, tests, suite raíz y build.
6. Actualizar template (`stripePlugin({ stripeSecretKey })`), README, spec/plan/tasks y `specs/README.md` con evidencia.

## Decisiones

- La paridad es literal con Payload 3.x; no se conservan opciones exclusivas de la implementación anterior (no había consumidores fuera del template).
- `webhooks` es función o mapa de handlers de Payload; la firma vive en `stripeWebhooksEndpointSecret` top-level.
- Los handlers de webhook reciben `flexicms` en lugar de `payload` por la regla de nomenclatura del repo.
- El webhook responde de inmediato y procesa en async; `@vercel/functions` es opcional y se importa dinámicamente.
- `sync` admite solo `customers`/`products` como Payload 3.x.
- `isTestKey` no se infiere: se usa el valor configurado, igual que Payload.
- El link Admin usa el UI field Svelte declarativo existente; no se exporta `./client` React.

## Riesgos

- El webhook asíncrono puede perder trabajo en entornos serverless sin `@vercel/functions`; es el comportamiento documentado de Payload.
- `stripeProxy`/REST permiten métodos reales del SDK listados en la allowlist; la allowlist estricta y el access son la barrera (no se añaden guards extra para no divergir de Payload).
- `handleDeleted` puede disparar `afterDelete` y reintentar borrar en Stripe (comportamiento conocido de Payload).
- El shortcut `NODE_ENV === 'test'` de Payload en hooks hace que los tests de sync deban controlar ese entorno para probar las llamadas reales.
- El endpoint REST depende de `addDataAndFileToRequest`; errores de parseo deben producir 500 como Payload.
- El cambio de middleware debe preservar el 404 para colecciones desconocidas.
