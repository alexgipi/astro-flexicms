# Plan Plugin Stripe — FlexiCMS

- **Última actualización:** 2026-09-30
- **Estado:** pendiente; no existe paquete Stripe ni integración en `defineConfig`.
- **Referencia:** `spec.md`; docs de Payload `../../../docs/plugins/stripe.mdx`.
- **Depende de:** `../spec.md`, contrato de custom endpoints y tipos `FlexiCmsRequest`.

## Estado actual

- `FlexiCmsConfig.endpoints` y `Endpoint` soportan rutas server-side añadidas a config (`src/lib/flexi/types.ts`).
- `runEndpoint` inyecta `req.flexicms`, `req.config`, `req.user` y `routeParams`; no hace access check por sí mismo (`src/lib/api/custom-endpoints.ts`).
- Los endpoints se despachan por orden; un path/method collision puede sombrear rutas, por lo que el plugin debe detectarla al componer config.
- No existe Stripe SDK como dependencia ni paquete `@flexicms/plugin-stripe`.
- La doc original Payload cubre REST, webhooks y sync; se acota el contrato FlexiCMS inicial a proxy allowlisted y webhooks firmados.

## Brechas

1. Necesita sistema de plugin de configuración para añadir endpoints.
2. Necesita envolver/verificar el body raw de Stripe webhooks sin parseo previo.
3. El endpoint REST custom no impone autenticación; el plugin debe exigir callback de access explícito.
4. Stripe SDK calls, firma, errores y secretos necesitan tests completamente offline.

## Enfoque

1. Crear paquete opcional con factory typed y endpoints registrados solo cuando sus opciones existan.
2. Implementar primero firma webhook y handlers; usar los eventos firmados como única entrada para lógica de negocio.
3. Implementar proxy REST detrás de lista exacta de métodos y callback de autorización obligatorio.
4. Detectar rutas duplicadas durante transformación y no sobrescribir endpoints del usuario.
5. Mockear Stripe SDK/transport en tests, mantener la suite sin credenciales y documentar idempotencia.

## Decisiones

- REST proxy y webhooks son opt-in independientes.
- No hay default de access permissivo; REST exige una política callback explícita.
- Evento verificado no implica dedupe; callback que falla resulta en respuesta reintentable, callbacks deben ser idempotentes.
- No se intenta sincronización DB↔Stripe en esta fase; es una futura spec independiente.
- No se prometen garantías de background execution que Astro/FlexiCMS no ofrecen actualmente.

## Riesgos

- Un proxy Stripe es un capability endpoint de alto impacto: una allowlist ancha puede permitir cambios destructivos.
- Body parsing antes de `constructEvent` invalida verificación y abre riesgo de aceptar eventos falsos.
- Reintentos externos pueden ejecutar handler varias veces; sin dedupe, lógica de negocio requiere idempotencia.
- Serverless puede terminar procesos; handlers largos necesitan un sistema de jobs separado, fuera de este plugin MVP.
