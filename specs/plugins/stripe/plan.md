# Plan Plugin Stripe — FlexiCMS

- **Última actualización:** 2026-10-01
- **Estado:** completado y verificado; nested REST/`stripeProxy`, sync customers/products, logs y link Admin Svelte implementados.
- **Referencia:** `spec.md`; docs locales `../../../docs/plugins/stripe.mdx`; Payload 3.x source `https://github.com/payloadcms/payload/tree/3.x/packages/plugin-stripe`.
- **Depende de:** `../spec.md`, contrato de custom endpoints y tipos `FlexiCmsRequest`.

## Estado actual

- `FlexiCmsConfig.endpoints` y `Endpoint` soportan rutas server-side añadidas a config (`src/lib/flexi/types.ts`).
- `runEndpoint` inyecta `req.flexicms`, `req.config`, `req.user` y `routeParams`; no hace access check por sí mismo (`src/lib/api/custom-endpoints.ts`).
- Los endpoints se despachan por orden; un path/method collision puede sombrear rutas, por lo que el plugin debe detectarla al componer config.
- `packages/plugin-stripe/` exporta `stripePlugin`, depende de Stripe SDK y es el primer consumidor real de `FlexiCmsPlugin`.
- La ruta `GET /api/stripe/hello` sirve como diagnóstico, no crea cliente Stripe y responde `Hello stripe`.
- `resolveStripeMethod` ahora recorre recursos Stripe anidados y limita el método final a recursos API reales (`packages/plugin-stripe/src/stripe-api.ts`).
- `stripeProxy` ofrece llamadas server-side anidadas sin registrar endpoint REST (`packages/plugin-stripe/src/stripe-api.ts`).
- Sync customers/products añade `stripeID`/`skipSync`, lifecycle hooks, webhook upsert/delete y mapping seguro (`packages/plugin-stripe/src/sync.ts`).
- El Admin Svelte renderiza y permite copiar el enlace Stripe desde `ui.admin.link`; `src/lib/admin/ui-link.ts` valida href HTTPS y codifica IDs.

## Implementación y evidencia

1. Métodos anidados, helper server-only, allowlist REST y request option guard: `packages/plugin-stripe/src/stripe-api.ts`, `plugin.ts` y `plugin.test.ts`.
2. Sync local↔Stripe, duplicados, campos gestionados, auth users, mapping y loop prevention: `packages/plugin-stripe/src/sync.ts` y `sync.test.ts`.
3. Firma raw y eventos síncronos con retry en error: `handleWebhook` en `packages/plugin-stripe/src/plugin.ts`.
4. Link HTTPS dinámico Svelte: `src/lib/admin/ui-link.ts`, `UIField.svelte` y `test/core/unit/fields-option2.unit.spec.ts`.
5. Docs/uso/config: `packages/plugin-stripe/README.md`; test offline: `pnpm test:plugin-stripe`.

## Enfoque

1. Se amplió el resolver anidado, manteniendo la allowlist y prohibiendo rutas a prototipos/internals.
2. Se implementó sync solo para customers/products con `overrideAccess: false` por defecto y opt-in explícito.
3. Se añadieron campos protegidos y `ui.admin.link`, sin React ni ejecución de código cliente.
4. Se añadieron logs opt-in con mensajes sin body, args ni secretos.
5. Se documentó que la aplicación valida el carrito y las cantidades antes de `checkout.sessions.create`.

## Decisiones

- REST proxy y webhooks son opt-in independientes.
- No hay default de access permissivo; REST exige una política callback explícita.
- El sync solo cubre recursos Stripe `customers` y `products`; no crea collections automáticamente.
- Webhooks permanecen awaited; errores de sync/handler devuelven 5xx y permiten retry, sin fire-and-forget.
- Writes inbound del sync respetan access por defecto; `overrideAccess` solo se activa por configuración explícita.
- Evento verificado no implica dedupe persistente; handlers y mappings deben ser idempotentes.
- No se prometen garantías de background execution que Astro/FlexiCMS no ofrecen actualmente.

## Riesgos

- Un proxy Stripe es un capability endpoint de alto impacto: una allowlist ancha puede permitir cambios destructivos.
- Crear una sesión Checkout vía REST no valida automáticamente cart, precio o cantidad; la ruta cliente no debe decidir datos de cobro.
- Stripe API calls desde hooks pueden completar antes de un fallo de persistencia local; se usan idempotency keys, pero una reconciliación/compensación duradera queda fuera de scope.
- Body parsing antes de `constructEvent` invalida verificación y abre riesgo de aceptar eventos falsos.
- Reintentos externos pueden ejecutar handler varias veces; sin dedupe, lógica de negocio requiere idempotencia.
- `admin.components.*` de Payload no se puede portar literalmente; Flexi debe renderizar el enlace con su campo UI Svelte.
