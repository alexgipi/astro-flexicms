# Spec Plugin Stripe — FlexiCMS

- **Referencia:** [`../../../docs/plugins/stripe.mdx`](../../../docs/plugins/stripe.mdx) (Payload CMS; funcionalidad a adaptar, no contrato literal).
- **Ámbito:** package opcional para integrar Stripe mediante endpoints REST proxy y webhooks verificados.
- **Última actualización:** 2026-09-30
- **Estado:** pendiente; no existe paquete Stripe ni plugin de configuración.
- **Depende de:** [`../spec.md`](../spec.md), endpoints REST custom y contexto de request de FlexiCMS.

## Contexto y alcance

El plugin de Payload incluye proxy REST, webhooks y sincronización bidireccional de colecciones. FlexiCMS ya permite registrar custom endpoints y hooks, pero no tiene plugin system ni Stripe integration.

La primera versión de FlexiCMS cubre endpoints explícitos de REST proxy y webhooks con firma verificada. La sincronización de documentos/recursos, creación automática de colecciones, UI Admin, GraphQL y trabajos asíncronos no forman parte de este contrato inicial.

## API propuesta

```ts
import { stripePlugin } from '@flexicms/plugin-stripe'

defineConfig({
  // ...
  plugins: [
    stripePlugin({
      stripeSecretKey: process.env.STRIPE_SECRET_KEY!,
      webhooks: {
        endpointSecret: process.env.STRIPE_WEBHOOKS_ENDPOINT_SECRET!,
        handlers: {
          'customer.subscription.updated': async ({ event, stripe, req }) => {
            // lógica de aplicación
          },
        },
      },
      rest: {
        allowedMethods: ['subscriptions.list'],
        access: async ({ req }) => Boolean(req.user),
      },
    }),
  ],
})
```

API conceptual: los nombres de endpoints/opciones se fijarán durante la implementación, manteniendo los requisitos de seguridad de esta spec.

## Requisitos

### SP1 — Package y configuración

- **SP1.1** El package `@flexicms/plugin-stripe` exporta `stripePlugin(options)` como plugin del core y declara Stripe SDK como dependencia propia.
- **SP1.2** `enabled` opcional tiene default `true`. Deshabilitado, el plugin no registra endpoints ni crea cliente Stripe ni exige secretos.
- **SP1.3** Cuando está habilitado, `stripeSecretKey` es obligatorio para las capacidades que llamen a Stripe.
- **SP1.4** Las capacidades son opt-in: no se registra REST proxy si no se configuró `rest`; no se registra endpoint de webhooks si no se configuró `webhooks`.
- **SP1.5** La transformación preserva endpoints existentes, verifica colisiones de método/ruta y falla durante config ante rutas duplicadas.
- **SP1.6** Los endpoints usan la abstracción `Endpoint` existente y sus paths son relativos al mount REST de FlexiCMS; no se crea un dispatcher paralelo.

### SP2 — Webhooks

- **SP2.1** `webhooks.endpointSecret` es obligatorio al habilitar webhooks y se usa para validar `Stripe-Signature` contra el cuerpo raw de la request, antes de procesar el evento.
- **SP2.2** La ruta default es `POST /api/stripe/webhooks` (path `stripe/webhooks` dentro de la config endpoint); un override de ruta solo se permite si evita colisiones.
- **SP2.3** El body raw se lee una sola vez para verificación criptográfica; el plugin no confía en un JSON ya parseado ni en un header sin firma válida.
- **SP2.4** Los handlers pueden declararse como mapa por tipo de evento o como callback general. Reciben evento verificado, cliente Stripe y request FlexiCMS tipada.
- **SP2.5** Handlers async se esperan antes de responder éxito. Una firma inválida devuelve error client-side sin llamar al handler; un handler fallido devuelve error server-side para permitir retry de Stripe.
- **SP2.6** Evento firmado pero no manejado se reconoce sin ejecutar lógica de negocio; el comportamiento se documenta para no provocar retries indefinidos.
- **SP2.7** Como Stripe puede reenviar eventos, los handlers deben diseñarse idempotentes. No se promete deduplicación persistente en esta versión.
- **SP2.8** No se confía en que el proceso siga vivo después de responder ni se añade `waitUntil`/cola de jobs.

### SP3 — REST proxy seguro

- **SP3.1** REST proxy está deshabilitado salvo configuración explícita `rest`.
- **SP3.2** `rest.allowedMethods` es una lista no vacía de nombres exactos de métodos del Stripe SDK. Se rechaza antes de invocar Stripe todo método ausente de la allowlist.
- **SP3.3** Habilitar el proxy requiere callback `access` explícito. El plugin pasa `req` y el callback debe autorizar la operación; ausencia/rechazo de usuario no concede acceso por defecto.
- **SP3.4** La ruta default es `POST /api/stripe/rest`. El body valida `stripeMethod` y argumentos `stripeArgs` antes de llamar al método permitido; errores y responses Stripe se serializan sin filtrar secretos.
- **SP3.5** El endpoint proxy no permite seleccionar hostname, secret key, Stripe account header, método HTTP arbitrario ni ruta fuera del SDK aprobado.
- **SP3.6** El plugin no interpreta autenticación: FlexiCMS inyecta `req.user` y el callback de access es responsable de autorizar. Las cookies/headers de FlexiCMS no se envían a Stripe.

### SP4 — Secretos, errores y observabilidad

- **SP4.1** Secret key y webhook secret se consumen server-side y nunca aparecen en la config efectiva serializada, endpoints, respuestas API o logs.
- **SP4.2** Los logs no incluyen body raw, firma, credenciales ni argumentos sensibles de Stripe.
- **SP4.3** Errores devueltos al cliente omiten stacks, headers y secretos; errores de configuración sí identifican qué opción falta sin incluir su valor.
- **SP4.4** Access y verificación de webhook se ejecutan antes de efectos sobre Stripe o callbacks de negocio.

### SP5 — Verificación y documentación

- **SP5.1** Tests sin llamadas externas prueban allowlist, access, colisión de ruta, verificación de firma, dispatch de eventos, error de handler y ausencia de registro cuando una feature no está configurada.
- **SP5.2** El test verifica que secret keys y webhook secrets no aparecen en response/logs.
- **SP5.3** El README explica configuración, endpoint paths, allowlist, idempotencia de webhooks y opt-in de cada superficie.

## Criterios de aceptación (Definition of Done)

- [ ] Package `@flexicms/plugin-stripe` usa el contrato común de plugins y declara dependencias/types.
- [ ] Webhooks verifican firma sobre cuerpo raw y solo después ejecutan handlers.
- [ ] REST proxy está desactivado por defecto, exige allowlist exacta y callback access explícito.
- [ ] Colisiones de rutas y errores se manejan de forma predecible y no filtran secretos.
- [ ] Tests no requieren Stripe credentials ni servicios externos.
- [ ] Typecheck package/raíz, tests del plugin, suite raíz relevante y build pasan.
- [ ] README cubre operación segura y límites runtime.

## Fuera de alcance inicial

- Sync bidireccional automático, mirror de Customers/Products/Subscriptions y campos `stripeID`.
- Crear colecciones automáticamente, migraciones DB o UI Admin.
- Deduplicación duradera de eventos, colas, reintentos internos y ejecución post-response.
- Checkout UI, Stripe Elements, Connect y gestión de cuenta.
- GraphQL o aceptar métodos REST no permitidos por allowlist.
