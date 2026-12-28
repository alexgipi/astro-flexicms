# @flexicms/plugin-stripe

Stripe plugin para FlexiCMS con paridad literal con `@payloadcms/plugin-stripe` 3.x: proxy REST bajo Access Control, webhooks verificados con respuesta inmediata, `stripeProxy` server-side y sync bidireccional de `customers`/`products`.

```ts
import { defineConfig } from '@flexicms/core/flexi';
import { stripePlugin } from '@flexicms/plugin-stripe';

export default defineConfig({
  // ...db, collections, etc.
  plugins: [
    stripePlugin({
      stripeSecretKey: process.env.STRIPE_SECRET_KEY!,
      stripeWebhooksEndpointSecret: process.env.STRIPE_WEBHOOKS_ENDPOINT_SECRET,
      logs: false,
      rest: {
        allowedMethods: ['subscriptions.list'],
        // access: async ({ req }) => Boolean(req.user),
      },
      webhooks: {
        'customer.subscription.updated': async ({ event, stripe, flexicms, req }) => {
          // Procesa únicamente eventos verificados.
        },
      },
      // webhooks: async (event, stripe) => { ... } // alternativa: función para todos los eventos
      sync: [
        {
          collection: 'customers',
          stripeResourceType: 'customers',
          stripeResourceTypeSingular: 'customer',
          fields: [{ fieldPath: 'name', stripeProperty: 'name' }],
        },
      ],
    }),
  ],
});
```

## Opciones

| Opción | Tipo | Default | Descripción |
| --- | --- | --- | --- |
| `stripeSecretKey` * | `string` | `undefined` | Stripe secret key. |
| `stripeWebhooksEndpointSecret` | `string` | `undefined` | Signing secret del webhook endpoint. |
| `rest` | `StripeRESTConfig` | `undefined` | Habilita `POST /api/stripe/rest` con allowlist exacta y access opcional. |
| `webhooks` | función o mapa | `undefined` | Handler para todos los eventos o mapa `{ [eventType]: handler }`. |
| `sync` | `SyncConfig[]` | `undefined` | Sync bidireccional de colecciones con recursos Stripe `customers`/`products`. |
| `logs` | `boolean` | `false` | Loguea eventos operativos del plugin. |
| `isTestKey` | `boolean` | `undefined` | Fuerza el prefijo `test/` del link Admin al Dashboard; no se infiere de la clave. |

`webhooks` recibe `{ config, event, flexicms, pluginConfig, req, stripe }`. En Payload el equivalente recibe `payload`; FlexiCMS usa la nomenclatura canónica `flexicms`.

Tipos exportados desde `@flexicms/plugin-stripe/types`: `StripePluginConfig`, `SanitizedStripePluginConfig`, `StripeWebhookHandler`, `StripeWebhookHandlers`, `FieldSyncConfig`, `SyncConfig`, `StripeRESTAccess`, `StripeRESTConfig` y `StripeProxy`.

## Endpoints

- `POST /api/stripe/webhooks`: siempre registrado.
- `POST /api/stripe/rest`: solo registrado cuando `rest` está configurado.

### REST proxy

`rest` exige un objeto con `allowedMethods` no vacío de nombres exactos de métodos Stripe. Las formas booleanas antiguas (`rest: true`) se rechazan. `access` es opcional: si se omite se aplica el access Admin de FlexiCMS (`admin` operation de la colección admin); si se pasa, se ejecuta `access({ req })`.

```ts
stripePlugin({
  stripeSecretKey: process.env.STRIPE_SECRET_KEY!,
  rest: {
    allowedMethods: ['subscriptions.list'],
    // access: async ({ req }) => Boolean(req.user),
  },
});
```

El handler replica a Payload:

- `401 { message: 'Unauthorized' }` si no hay usuario autenticado.
- `403 { message: 'Forbidden' }` si el access deniega.
- `400 { message: 'Invalid request' }` si `stripeMethod` no es un string no vacío de la allowlist o `stripeArgs` no es array.
- `500 { message: 'Internal server error' }` si el body no parsea, `rest` está deshabilitado, access lanza o el proxy lanza.
- En éxito responde `{ status: 200, data }` con HTTP 200; un error de Stripe del proxy responde `{ status: 404, message: 'A Stripe API error has occurred: ...' }` con HTTP 404.

```ts
const res = await fetch('/api/stripe/rest', {
  method: 'POST',
  credentials: 'include',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    stripeMethod: 'subscriptions.list',
    stripeArgs: [{ customer: 'abc' }],
  }),
});
```

### Webhooks

Configura `stripeWebhooksEndpointSecret` y el endpoint `/api/stripe/webhooks`:

- Sin secreto configurado responde `200 { received: true }` sin procesar.
- Sin header `stripe-signature` responde `200 { received: true }` sin procesar.
- Con firma inválida responde `400 { received: true }` y no ejecuta handlers ni sync.
- Con evento válido responde inmediatamente y ejecuta primero `handleWebhooks` (sync) y después `webhooks` de forma asíncrona. Si `@vercel/functions` está instalado y exporta `waitUntil`, se usa para mantener vivo el proceso; si no, se ejecuta en segundo plano sin bloquear la respuesta (mismo comportamiento que Payload).

Ejemplo local con Stripe CLI:

```bash
stripe listen --forward-to localhost:4321/api/stripe/webhooks
```

## `stripeProxy`

```ts
import { stripeProxy } from '@flexicms/plugin-stripe';

const result = await stripeProxy({
  stripeSecretKey: process.env.STRIPE_SECRET_KEY!,
  stripeMethod: 'customers.create',
  stripeArgs: [{ email: 'user@example.com' }],
});

if (result.status === 200) {
  // result.data
}
if (result.status >= 400) {
  console.error(result.message);
}
```

Valida `stripeMethod` (string), `stripeArgs` (array) y que el método exista en el Stripe SDK; un fallo de la API Stripe devuelve `{ status: 404, message: 'A Stripe API error has occurred: ...' }`.

## Sync

`sync` compone sobre la colección existente:

- Campos `stripeID` (`text`, read-only, `saveToJWT: true`, access create/update `false`), `skipSync` (`checkbox`, read-only, access create/update `false`) y `docUrl` (`ui`, link HTTPS al Dashboard Stripe con prefijo `test/` si `isTestKey`).
- Hooks al final de los existentes: `beforeValidate: createNewInStripe`, `beforeChange: syncExistingWithStripe`, `afterDelete: deleteFromStripe`.
- Webhooks `STRIPE_TYPE.created`/`updated` actualizan o crean el documento local; `deleted` lo elimina. El matching usa `stripeResourceTypeSingular`.
- En colecciones `auth`, busca por email existente y actualiza; si no existe crea con contraseña aleatoria (`password`/`passwordConfirm`) y `disableVerificationEmail: true`.
- Los mapeos son de campos top-level (`fieldPath`) y propiedades Stripe con dot notation (`stripeProperty`) mediante `getSyncedFields`/`deepen`, igual que Payload.

## Notas de seguridad y límites

- `stripeSecretKey` y `stripeWebhooksEndpointSecret` quedan capturados server-side; no se añaden a la config efectiva serializada ni a respuestas/logs.
- La allowlist REST es exacta (sin comodines). Revisa siempre `allowedMethods` y el access antes de exponer operaciones destructivas.
- `stripeProxy`/REST no validan carrito, precios ni ownership; esa lógica pertenece a la aplicación.
- Los webhooks se ejecutan en modo fire-and-forget tras responder; los handlers deben ser idempotentes (Stripe puede reintentar).
- Igual que Payload, los hooks de sync tienen un atajo cuando `NODE_ENV === 'test'` (`createNewInStripe` asigna `stripeID: 'test'` y `deleteFromStripe` no llama a Stripe).
- El link Admin usa el campo UI Svelte declarativo; no se exporta el componente React `LinkToDoc` de Payload.

Tests offline (sin credenciales Stripe):

```bash
pnpm test:plugin-stripe
```
