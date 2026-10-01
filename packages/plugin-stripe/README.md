# @flexicms/plugin-stripe

Plugin server-side de FlexiCMS para una ruta diagnóstica, REST proxy allowlisted, helper server-side, webhooks verificados y sync opcional de customers/products.

```ts
import { defineConfig } from './src/lib/flexi';
import { stripePlugin } from '@flexicms/plugin-stripe';

export default defineConfig({
  // ...db, collections, etc.
  plugins: [
    stripePlugin({
      stripeSecretKey: process.env.STRIPE_SECRET_KEY,
      logs: false,
      webhooks: {
        endpointSecret: process.env.STRIPE_WEBHOOKS_ENDPOINT_SECRET!,
        handlers: {
          'customer.subscription.updated': async ({ event, stripe, req }) => {
            // Procesa únicamente eventos verificados; diseña handlers idempotentes.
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
});
```

## Endpoints

- Diagnóstico: `GET /api/stripe/hello` responde texto plano `Hello stripe`. No requiere credenciales Stripe y se registra mientras el plugin esté habilitado; es una ruta de prueba.
- Webhooks: `POST /api/stripe/webhooks` (opcionalmente `webhooks.path`). Verifica `Stripe-Signature` contra el cuerpo raw antes de ejecutar handlers. Un evento válido sin handler se reconoce con `200`; un handler que falla devuelve `500` para permitir retries de Stripe.
- REST: `POST /api/stripe/rest` (opcionalmente `rest.path`). Solo se registra si se configura `rest`; `allowedMethods` acepta nombres exactos anidados, como `checkout.sessions.create`, y `access` es obligatorio para cada request. Una respuesta exitosa tiene forma `{ status: 200, data: ... }`.
- El webhook también se registra al activar `sync`; para sync hay que configurar `webhooks.endpointSecret`.
- `enabled: false` no valida credenciales, crea el cliente ni añade endpoints. El ping diagnóstico no necesita claves; webhooks, REST o sync requieren `stripeSecretKey`.
- `logs` es opt-in (default `false`). `isTestKey` puede fijarse explícitamente; por defecto se infiere de una clave `sk_test_`/`rk_test_` y solo afecta el link Admin.

Los endpoints son custom endpoints normales de FlexiCMS y sus paths son relativos al mount REST. La configuración falla ante colisiones con endpoints globales, de colecciones o de globals ya existentes.

## Sync bidireccional

`sync` enlaza una colección existente con un recurso Stripe `customers` o `products`:

```ts
sync: [{
  collection: 'products',
  stripeResourceType: 'products',
  fields: [
    { fieldPath: 'name', stripeProperty: 'name' },
    { fieldPath: 'details.summary', stripeProperty: 'description' },
  ],
  // overrideAccess: true, // solo si decides explícitamente que webhooks pueden saltar Access Control
}]
```

Los hooks sincronizan create/update/delete/duplicate local a Stripe; los webhooks `customer.*` y `product.*` created/updated/deleted aplican cambios al documento FlexiCMS. `fieldPath` admite campos raíz y grupos; `stripeProperty` admite dot notation. La sync añade `stripeID` y `skipSync` protegidos, junto con un enlace Admin HTTPS a Stripe. Las collections auth requieren mapping `email` ↔ `email`; las altas entrantes generan una contraseña aleatoria y omiten el email de verificación. Al completar un duplicate, solo se persisten `stripeID`/`skipSync` mediante el adapter para no volver a ejecutar los hooks de usuario.

Por seguridad, los writes entrantes respetan access por defecto (`overrideAccess: false`). Habilitar el override es opt-in por sync. Las operaciones Stripe se ejecutan dentro de los hooks y son awaited; un fallo devuelve error para permitir retry. El sistema usa idempotency key en creaciones locales y un marcador de contexto para evitar loops de webhooks.

## Helper server-side

Para llamar a Stripe desde código de servidor sin habilitar un endpoint HTTP:

```ts
import { stripeProxy } from '@flexicms/plugin-stripe';

const result = await stripeProxy({
  stripeSecretKey: process.env.STRIPE_SECRET_KEY!,
  stripeMethod: 'checkout.sessions.create',
  stripeArgs: [{ mode: 'payment', line_items: validatedLineItems }],
});
```

El helper no valida carrito, precios ni ownership: esa lógica debe ejecutarse antes de la llamada. No lo importes en código cliente.

## Seguridad y operación

- La API key y el signing secret quedan capturados server-side por los handlers; no se añaden a la config efectiva ni se devuelven en respuestas.
- El proxy no permite enviar credenciales, host, headers, `stripeAccount`, request options equivalentes ni claves de prototipo desde `stripeArgs`. No reenvía cookies ni headers de FlexiCMS a Stripe.
- La allowlist es una restricción de método, no una política de autorización: `rest.access` debe autorizar explícitamente cada operación.
- Payload usa acceso Admin por defecto en el proxy; FlexiCMS conserva una política fail-closed y exige `rest.access` explícito.
- El REST responde `{ status, data }` en éxito y `{ status, message }` en error. `stripeProxy` usa el mismo resultado tipado.
- Stripe puede reenviar webhooks. No hay deduplicación persistente; los handlers deben ser idempotentes. No se promete ejecución en background tras responder.
- `checkout.sessions.create` está disponible a través del REST proxy o `stripeProxy`, pero ninguno construye ni valida un carrito ecommerce. Nunca permitas que el cliente elija directamente precios o line items sin validación server-side.
- El enlace Admin es una opción declarativa Svelte; no instala componentes React de Payload.

Las pruebas del paquete son offline y no requieren credenciales ni llamadas a Stripe.
