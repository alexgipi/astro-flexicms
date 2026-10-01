# Spec Plugin Stripe — FlexiCMS

- **Referencia:** [`../../../docs/plugins/stripe.mdx`](../../../docs/plugins/stripe.mdx) y [Payload 3.x source](https://github.com/payloadcms/payload/tree/3.x/packages/plugin-stripe) (inspiración, no contrato literal).
- **Ámbito:** integración server-side de Stripe: ruta diagnóstica, REST proxy anidado, helper `stripeProxy`, webhooks y sync bidireccional de customers/products, con link Admin Svelte.
- **Última actualización:** 2026-10-01
- **Estado:** implementada y verificada; ruta diagnóstica, proxy anidado, `stripeProxy`, webhooks, sync customers/products, logs y link Admin Svelte.
- **Depende de:** [`../spec.md`](../spec.md), endpoints REST custom y contexto de request de FlexiCMS.

## Contexto y alcance

El plugin de Payload incluye proxy REST, webhooks y sincronización bidireccional de colecciones. FlexiCMS ya permite registrar custom endpoints y hooks; esta spec añade la integración Stripe sobre el sistema de plugins de configuración.

La adaptación cubre las capacidades de servidor del plugin Payload: proxy REST, helper de servidor, webhooks, sync limitado a collections configuradas y campos/link Admin para Svelte. No crea colecciones, carritos ni sesiones Checkout por sí sola; `checkout.sessions.create` se podrá invocar mediante la API anidada, pero la aplicación debe validar el carrito y precios en servidor.

## API propuesta

```ts
import { stripePlugin } from '@flexicms/plugin-stripe'

defineConfig({
  // ...
  plugins: [
    stripePlugin({
      stripeSecretKey: process.env.STRIPE_SECRET_KEY!,
      logs: false,
      webhooks: {
        endpointSecret: process.env.STRIPE_WEBHOOKS_ENDPOINT_SECRET!,
        handlers: {
          'customer.subscription.updated': async ({ event, stripe, req }) => {
            // lógica de aplicación
          },
        },
      },
      rest: {
        allowedMethods: ['checkout.sessions.create', 'subscriptions.list'],
        access: async ({ req }) => req.user?.role === 'admin',
      },
      sync: [
        {
          collection: 'products',
          stripeResourceType: 'products',
          fields: [{ fieldPath: 'name', stripeProperty: 'name' }],
        },
      ],
    }),
  ],
})
```

La API implementada conserva esos nombres y añade `path?` en cada capacidad para overrides explícitos sin colisión.

## Requisitos

### SP1 — Package y configuración

- **SP1.1** El package `@flexicms/plugin-stripe` exporta `stripePlugin(options)` como plugin del core y declara Stripe SDK como dependencia propia.
- **SP1.2** `enabled` opcional tiene default `true`. Deshabilitado, el plugin no registra endpoints ni crea cliente Stripe ni exige secretos.
- **SP1.3** Cuando está habilitado, `stripeSecretKey` es obligatorio para las capacidades que llamen a Stripe.
- **SP1.4** Las capacidades son opt-in: no se registra REST proxy si no se configuró `rest`; no se registra endpoint de webhooks si no se configuró `webhooks`.
- **SP1.5** La transformación preserva endpoints existentes, verifica colisiones de método/ruta y falla durante config ante rutas duplicadas.
- **SP1.6** Los endpoints usan la abstracción `Endpoint` existente y sus paths son relativos al mount REST de FlexiCMS; no se crea un dispatcher paralelo.
- **SP1.7** Mientras el plugin esté habilitado, añade `GET /api/stripe/hello`, que devuelve exactamente `Hello stripe` como texto plano y no requiere cliente ni credenciales Stripe.
- **SP1.8** `logs?: boolean` habilita logs operativos seguros; `isTestKey?: boolean` controla el enlace Admin y por defecto se infiere del prefijo de la clave sin serializarla.
- **SP1.9** Exporta `stripeProxy({ stripeSecretKey, stripeMethod, stripeArgs })` para llamadas directas desde servidor, con rutas anidadas y resultado `{ status, data?, message? }`; no crea rutas ni elimina la responsabilidad de validar la operación.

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
- **SP3.2** `rest.allowedMethods` es una lista no vacía de nombres exactos de métodos del Stripe SDK, incluyendo rutas anidadas como `checkout.sessions.create`. Se rechaza antes de invocar Stripe todo método ausente de la allowlist.
- **SP3.3** Habilitar el proxy requiere callback `access` explícito. El plugin pasa `req` y el callback debe autorizar la operación; ausencia/rechazo de usuario no concede acceso por defecto.
- **SP3.4** La ruta default es `POST /api/stripe/rest`. El body valida `stripeMethod` y argumentos `stripeArgs` antes de llamar al método permitido; responde `{ status, data?, message? }` sin filtrar secretos.
- **SP3.5** El endpoint proxy no permite seleccionar hostname, secret key, Stripe account header, request options sensibles, claves de prototipo, método HTTP arbitrario ni ruta fuera del SDK aprobado.
- **SP3.6** El plugin no interpreta autenticación: FlexiCMS inyecta `req.user` y el callback de access es responsable de autorizar. Las cookies/headers de FlexiCMS no se envían a Stripe.

### SP4 — Sync bidireccional

- **SP4.1** `sync` es opcional y admite solo `customers` y `products`; cada entrada apunta a una colección existente y declara mappings `{ fieldPath, stripeProperty }`.
- **SP4.2** `fieldPath` admite paths raíz y grupos/named tabs; `stripeProperty` admite dot notation. Paths vacíos, duplicados, inexistentes o con segmentos de prototipo fallan durante `defineConfig`.
- **SP4.3** El plugin añade `stripeID` y `skipSync` protegidos contra escrituras del cliente, además de un `ui` con enlace dinámico al Dashboard Stripe (test/live).
- **SP4.4** Create/update/delete locales crean/actualizan/eliminan el recurso Stripe correspondiente; una edición sin `stripeID` crea y enlaza el recurso. Los duplicados crean un recurso Stripe nuevo. Los hooks existentes se conservan y se componen.
- **SP4.5** Webhooks firmados `customer.*`/`product.*` created/updated/deleted upsert/delete el documento FlexiCMS y no vuelven a emitir escrituras a Stripe.
- **SP4.6** `sync.overrideAccess` default `false`; usar `true` requiere opt-in por sync config, y solo se aplica a operaciones derivadas de webhooks ya verificados.
- **SP4.7** Create remoto usa idempotency key estable por documento cuando hay ID local; reintentos no deben generar clientes/productos duplicados.
- **SP4.8** En collections auth, sync entrante requiere mapping de email; crea sin email de verificación una contraseña aleatoria que no se devuelve, y omite (sin retry) customers remotos sin email.

### SP5 — Secretos, errores y observabilidad

- **SP5.1** Secret key y webhook secret se consumen server-side y nunca aparecen en la config efectiva serializada, endpoints, respuestas API o logs.
- **SP5.2** Los logs opcionales no incluyen body raw, firma, credenciales, datos mapeados ni argumentos sensibles de Stripe.
- **SP5.3** Errores devueltos al cliente omiten stacks, headers y secretos; errores de configuración sí identifican qué opción falta sin incluir su valor.
- **SP5.4** Access y verificación de webhook se ejecutan antes de efectos sobre Stripe o callbacks de negocio.
- **SP5.5** Webhooks siguen siendo síncronos/awaited en esta fase: error de handler o sync devuelve 5xx para reintento; no fire-and-forget sin garantía de ejecución del adapter.

### SP6 — Admin

- **SP6.1** El enlace Admin se renderiza con componentes Svelte existentes, abre solo URLs HTTPS construidas desde un `stripeID` codificado, ofrece copiar el enlace y no usa código React de Payload.
- **SP6.2** Los campos del sistema son read-only en Admin y write-protected/field-access denied para clientes; el link tras duplicar persiste solo esos dos campos con el adapter, sin volver a ejecutar hooks de usuario ni conceder permisos generales.

### SP7 — Verificación y documentación

- **SP7.1** Tests offline cubren nested REST, `stripeProxy`, allowlist/access, signature/dispatch, sync local↔Stripe, loop prevention, mapping, Admin link y logs.
- **SP7.2** Tests verifican que API/webhook secrets y datos sensibles no aparecen en responses/logs.
- **SP7.3** El README explica las capacidades, límite de Checkout seguro, paths, sync, idempotencia, access y opt-in.

## Criterios de aceptación (Definition of Done)

- [x] Package `@flexicms/plugin-stripe` usa el contrato común de plugins y declara dependencias/types.
- [x] La ruta diagnóstica GET responde `Hello stripe` sin credenciales Stripe.
- [x] Webhooks verifican firma sobre cuerpo raw y solo después ejecutan handlers.
- [x] REST proxy está desactivado por defecto, exige allowlist exacta y callback access explícito.
- [x] Colisiones de rutas y errores se manejan de forma predecible y no filtran secretos.
- [x] Tests no requieren Stripe credentials ni servicios externos.
- [x] Typecheck package/raíz, tests del plugin, suite raíz y build pasan.
- [x] README cubre operación segura y límites runtime.
- [x] REST y `stripeProxy` admiten llamadas exactas a métodos Stripe anidados.
- [x] Sync bidireccional de customers/products conserva hooks existentes, protege fields y evita loops.
- [x] El enlace Dashboard dinámico usa el Admin Svelte actual y valida solo HTTPS.
- [x] Logs/config/client tests y docs cubren toda la superficie nueva.

## Fuera de alcance inicial

- Sync de Stripe resources distintos de customers/products; collections y migraciones automáticas.
- UI de carrito/checkout, catálogo/precios de ecommerce, Stripe Elements, Connect y gestión de cuenta. El helper/proxy puede invocar Checkout Sessions, pero no valida la lógica de negocio.
- Componentes React/Admin específicos de Payload; FlexiCMS renderiza el link Svelte descrito en este contrato.
- Deduplicación duradera, colas, reintentos internos y ejecución post-response/`waitUntil`.
- GraphQL o métodos REST que no estén en la allowlist.
