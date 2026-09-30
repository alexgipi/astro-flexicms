# Tasks Plugin Stripe — FlexiCMS

- **Estado:** pendiente; no existe paquete Stripe ni integración en `defineConfig`.

## Fase 1 — Package y endpoint webhooks

- [ ] Crear `packages/plugin-stripe` como `@flexicms/plugin-stripe` con dependencia Stripe y exports TypeScript.
- [ ] Definir options/handlers typed y disabled sin inicializar SDK.
- [ ] Registrar webhook endpoint solo cuando `webhooks` está configurado.
- [ ] Leer raw body una vez y verificar firma antes de dispatch.
- [ ] Probar evento válido/inválido, event no manejado y error async de handler.

## Fase 2 — REST proxy

- [ ] Registrar endpoint solo con opción `rest` explícita.
- [ ] Validar allowlist exacta y argumentos antes de invocar Stripe SDK.
- [ ] Exigir y ejecutar callback access en cada request.
- [ ] Probar usuario ausente/denegado, método permitido/bloqueado y colisión de ruta.

## Fase 3 — Seguridad y verificación

- [ ] Sanitizar errores y asegurar que secretos/headers/body sensible no se filtran.
- [ ] Ejecutar tests mockeados sin credenciales externas.
- [ ] Ejecutar typecheck del paquete y raíz, tests relevantes y build.
- [ ] Documentar endpoints, allowlist, idempotencia, retries y requisitos de secret env.

## Diferido

- [ ] Evaluar `sync` bidireccional solo mediante una spec separada con mapping, autoridad de datos, idempotencia y migraciones definidos.
