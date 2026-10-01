# Tasks Plugin Stripe — FlexiCMS

- **Estado:** completado y verificado; nested REST/`stripeProxy`, sync customers/products, logs y link Admin Svelte implementados.

## Fase 1 — Package y endpoint webhooks

- [x] Crear `packages/plugin-stripe` como `@flexicms/plugin-stripe` con dependencia Stripe y exports TypeScript.
- [x] Añadir `GET /api/stripe/hello` para comprobar el plugin sin credenciales ni llamadas a Stripe.
- [x] Definir options/handlers typed y disabled sin inicializar SDK.
- [x] Registrar webhook endpoint solo cuando `webhooks` está configurado.
- [x] Leer raw body una vez y verificar firma antes de dispatch.
- [x] Probar evento válido/inválido, evento no manejado y error async de handler.

## Fase 2 — REST proxy

- [x] Registrar endpoint solo con opción `rest` explícita.
- [x] Validar allowlist exacta y argumentos antes de invocar Stripe SDK.
- [x] Exigir y ejecutar callback access en cada request.
- [x] Probar usuario ausente/denegado, método permitido/bloqueado y colisión de ruta.

## Fase 3 — Seguridad y verificación

- [x] Sanitizar errores y asegurar que secretos/headers/body sensible no se filtran.
- [x] Ejecutar tests offline sin credenciales externas.
- [x] Ejecutar typecheck del paquete y raíz, suite relevante y build.
- [x] Documentar endpoints, allowlist, idempotencia, retries y requisitos de secret env.

## Fase 4 — Métodos anidados y helper server-side

- [x] Resolver rutas Stripe anidadas (`checkout.sessions.create`) hasta un método API real; bloquear prototipos e internals.
- [x] Exportar `stripeProxy` server-only con respuesta tipada `status/data/message`.
- [x] Mantener allowlist y validación de argumentos/request options en `/api/stripe/rest`.
- [x] Probar nested REST y `stripeProxy` offline, incluido rechazo de métodos internos/desconocidos.

## Fase 5 — Sync customers/products

- [x] Definir `StripeSyncConfig` con colección, resource type, mappings y `overrideAccess` fail-closed.
- [x] Validar colección/mappings/field conflicts durante `defineConfig`.
- [x] Añadir `stripeID`/`skipSync` protegidos y componer lifecycle hooks sin reemplazar los existentes.
- [x] Sync de create/update/delete/duplicate local a Stripe, con idempotency key al crear.
- [x] Sync de webhooks customer/product created/updated/deleted a través de `req.flexicms`, previniendo loops.
- [x] Cubrir auth collections con mapping de email, password aleatoria y sin email de verificación.
- [x] Probar error/retry, reintento idempotente, rutas/hooks preservados y access explícito.

## Fase 6 — Admin y logging

- [x] Añadir link/copy dinámico HTTPS a `stripeID` en `type: 'ui'`, compatible con Svelte y con prefijo test/live.
- [x] Rechazar URL prefixes inseguros y codificar el Stripe ID al renderizar.
- [x] Añadir `logs?: boolean` para eventos operativos sin registrar secretos/PII/body.
- [x] Ampliar `fields/ui` spec, tests y Admin checks para la opción de link.

## Fase 7 — Validación y documentación

- [x] Probar proxy anidado, helper, sync, access, UI link, logs y errores offline.
- [x] Typecheck package/raíz, ejecutar suite raíz y build.
- [x] Actualizar README, DoD/plan/tasks y `specs/README.md` con evidencia.
