# Spec Plugin Stripe — FlexiCMS

- **Referencia:** [`../../../docs/plugins/stripe.mdx`](../../../docs/plugins/stripe.mdx) y [Payload 3.x source](https://github.com/payloadcms/payload/tree/3.x/packages/plugin-stripe).
- **Ámbito:** paridad literal con `@payloadcms/plugin-stripe` 3.x: opciones, endpoints `/api/stripe/webhooks` y `/api/stripe/rest`, proxy REST server-side `stripeProxy`, webhooks asíncronos con `waitUntil`, sincronización bidireccional `sync` y link Admin.
- **Última actualización:** 2026-12-27
- **Estado:** implementado y verificado; paridad literal con Payload 3.x.
- **Depende de:** [`../spec.md`](../spec.md), endpoints REST custom, request de FlexiCMS (`req.flexicms`, `req.config`, `req.user`), `addDataAndFileToRequest` y resolución de access del Admin.

## Paridad y adaptaciones de plataforma

El contrato funcional es **exactamente el de Payload 3.x**, incluidas las opciones, la forma de los tipos exportados, los nombres y formas de las respuestas HTTP, el orden de validaciones, el comportamiento de los hooks `sync`, el flag `skipSync`, los mensajes de error del sanitizador REST y el comportamiento asíncrono de los webhooks.

Solo se adaptan los puntos impuestos por la arquitectura de FlexiCMS, sin cambiar comportamiento:

- `defineConfig` y `FlexiCmsPlugin` sustituyen a `buildConfig`/`Payload`.
- La instancia/contexto global se llama **`flexicms`** (`req.flexicms`); los callbacks de webhook reciben `flexicms` donde Payload recibe `payload` (nomenclatura canónica de FlexiCMS).
- `canAccessAdmin` de Payload se implementa con `resolveAccess` de FlexiCMS sobre la colección admin (`admin` operation), con la misma semántica de usuario/colección admin.
- El link Admin de Payload (`LinkToDoc`, React) se renderiza con el mecanismo declarativo Svelte ya existente (`type: 'ui'` + `admin.link`), sin componente React.
- Los logs usan consola (`console.info`/`console.error`) en lugar de `payload.logger`, sin incluir secretos.

## API

```ts
import { defineConfig } from '@flexicms/core/flexi'
import { stripePlugin } from '@flexicms/plugin-stripe'

defineConfig({
  // ...
  plugins: [
    stripePlugin({
      stripeSecretKey: process.env.STRIPE_SECRET_KEY!,
      stripeWebhooksEndpointSecret: process.env.STRIPE_WEBHOOKS_ENDPOINT_SECRET,
      logs: false,
      isTestKey: false,
      rest: {
        allowedMethods: ['subscriptions.list'],
        // access: async ({ req }) => Boolean(req.user),
      },
      webhooks: {
        'customer.subscription.updated': async ({ event, stripe, flexicms, req, config, pluginConfig }) => {
          // lógica de aplicación
        },
      },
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
})
```

### Tipos exportados

`@flexicms/plugin-stripe/types` exporta exactamente los tipos de Payload 3.x, adaptando `FlexiCmsConfig`/`FlexiCms`:

- `StripePluginConfig`
- `SanitizedStripePluginConfig`
- `StripeWebhookHandler<T = any>`
- `StripeWebhookHandlers`
- `FieldSyncConfig`
- `SyncConfig`
- `StripeRESTAccess`
- `StripeRESTConfig`
- `StripeProxy`

Formas relevantes:

```ts
type StripePluginConfig = {
  isTestKey?: boolean
  logs?: boolean
  rest?: StripeRESTConfig
  stripeSecretKey: string
  stripeWebhooksEndpointSecret?: string
  sync?: SyncConfig[]
  webhooks?: StripeWebhookHandler | StripeWebhookHandlers
}

type StripeWebhookHandler<T = any> = (args: {
  config: FlexiCmsConfig
  event: T
  flexicms: FlexiCms
  pluginConfig?: StripePluginConfig
  req: FlexiCmsRequest
  stripe: Stripe
}) => Promise<void> | void

type FieldSyncConfig = { fieldPath: string; stripeProperty: string }

type SyncConfig = {
  collection: string
  fields: FieldSyncConfig[]
  stripeResourceType: 'customers' | 'products'
  stripeResourceTypeSingular: 'customer' | 'product'
}

type StripeRESTAccess = (args: { req: FlexiCmsRequest }) => boolean | Promise<boolean>
type StripeRESTConfig = { access?: StripeRESTAccess; allowedMethods: readonly string[] }

type StripeProxy = (args: {
  stripeArgs: any[]
  stripeMethod: string
  stripeSecretKey: string
}) => Promise<{ data?: any; message?: string; status: number }>

type SanitizedStripePluginConfig = {
  rest?: StripeRESTConfig
  sync: SyncConfig[]
} & Omit<StripePluginConfig, 'rest' | 'sync'>
```

## Requisitos

### SP1 — Package, opciones y transformación de config

- **SP1.1** El package `@flexicms/plugin-stripe` exporta `stripePlugin` y `stripeProxy` en `.`, y los tipos de Payload en `./types` (`FieldSyncConfig`, `SanitizedStripePluginConfig`, `StripePluginConfig`, `StripeProxy`, `StripeRESTAccess`, `StripeRESTConfig`, `StripeWebhookHandler`, `StripeWebhookHandlers`, `SyncConfig`). Declara `stripe` como dependencia propia.
- **SP1.2** `StripePluginConfig` replica las opciones de Payload: `stripeSecretKey: string` requerido, `stripeWebhooksEndpointSecret?`, `rest?`, `webhooks?` (función o mapa por tipo de evento), `sync?`, `logs?`, `isTestKey?`. No existen opciones propias de FlexiCMS como `enabled`, `webhooks.endpointSecret`, `webhooks.handlers`, `path` ni endpoint `/stripe/hello`.
- **SP1.3** La transformación conserva los endpoints existentes y añade **siempre** `POST /stripe/webhooks`; añade `POST /stripe/rest` solo cuando `rest` queda habilitado tras sanitizar. No registra un dispatcher paralelo: usa la abstracción `Endpoint` de FlexiCMS y paths relativos al mount REST.
- **SP1.4** `sanitizeStripeRESTConfig` replica a Payload: `undefined`/`false` deshabilitan `rest`; cualquier otro valor debe ser objeto con `allowedMethods` no vacío de strings no vacíos (sin `*` ni comodines) y `access` opcional que, si existe, debe ser función. Agrupa duplicados con `Set`, congela el array y lanza el error exacto `The Stripe REST endpoint now requires an object with a non-empty allowedMethods array of exact method names.` en caso inválido.
- **SP1.5** `logs` es opt-in (default falsy); cuando está activo registra los eventos operativos que registra Payload sin incluir credenciales, firmas, body raw ni datos de mappings. `isTestKey` se usa tal cual se configura (sin inferirlo de la clave) para construir el link Admin test/live.
- **SP1.6** `stripePlugin` devuelve una función de config (`FlexiCmsPlugin`); la clave y el secreto de webhook quedan capturados server-side y no se añaden a la config efectiva serializada, respuestas ni logs.
- **SP1.7** `stripeProxy` replica el helper de Payload: crea `Stripe` con `apiVersion: '2022-08-01'` y `appInfo`; resuelve `stripeMethod` con dot notation y bindea el contexto del recurso top-level (sin bloquear métodos reales del SDK más allá de lo que hace Payload); si `stripeMethod` no es string lanza `You must provide a Stripe method to call.`; si `stripeArgs` no es array lanza `Argument 'stripeArgs' must be an array.`; si el método no es una función/parte del SDK lanza `The provided Stripe method of '<method>' is not a part of the Stripe API.`; éxito `{ data, status: 200 }`; error de la llamada Stripe `{ message: 'A Stripe API error has occurred: <error>', status: 404 }`.

### SP2 — REST proxy `/api/stripe/rest`

- **SP2.1** El endpoint `POST /api/stripe/rest` solo existe si `rest` está configurado y sanitizado; si el handler se invoca mientras está deshabilitado devuelve `500 { message: 'Internal server error' }` y registra el error.
- **SP2.2** El handler replica el orden de Payload: primero parsea el body con `addDataAndFileToRequest` (error de parseo → `500 { message: 'Internal server error' }`), luego exige `req.user` (ausente → `401 { message: 'Unauthorized' }` antes de autorizar o llamar a Stripe).
- **SP2.3** La autorización usa `rest.access({ req })` si existe; si no, aplica el access Admin por defecto de FlexiCMS/Payload (`admin` operation de la colección admin con `req.user`; usuario de otra colección sin `access.admin` denegado). Denegación → `403 { message: 'Forbidden' }`; excepción de access → `500 { message: 'Internal server error' }` sin llamar a Stripe.
- **SP2.4** Valida `req.data.stripeMethod` como string no vacío incluido exactamente en `allowedMethods` (lista vacía rechaza todo) y `req.data.stripeArgs` como array; cualquier fallo → `400 { message: 'Invalid request' }` sin invocar Stripe.
- **SP2.5** En éxito/error de la llamada al proxy devuelve `Response.json(resultado, { status: resultado.status })`, de modo que un error de Stripe sale con `status: 404` del proxy igual que en Payload. Una excepción no capturada del proxy → `500 { message: 'Internal server error' }`.
- **SP2.6** Las respuestas propias del handler (401/403/400/500) solo contienen `{ message }`; los errores devueltos por el proxy propagan el objeto tipado completo `{ status, message }` con su status HTTP. Nunca se exponen stack, headers, request options ni secretos. Los logs de error usan el mensaje/objeto de error sin incluir credenciales.

### SP3 — Webhooks `/api/stripe/webhooks`

- **SP3.1** `POST /api/stripe/webhooks` está siempre registrado. Si `stripeWebhooksEndpointSecret` no está configurado, responde `200 { received: true }` sin procesar eventos.
- **SP3.2** Con secreto configurado crea un cliente Stripe (`apiVersion: '2022-08-01'`, `appInfo`) y lee el cuerpo raw con `req.text()` una sola vez y el header `stripe-signature`.
- **SP3.3** Sin header de firma responde `200 { received: true }` sin procesar. Con firma inválida o payload que no construye evento, registra el error y responde `400 { received: true }` sin ejecutar handlers ni sync.
- **SP3.4** Un evento válido se procesa **asíncronamente sin esperar antes de responder**: se lanza `fireWebhooks` como fire-and-forget; si el módulo opcional `@vercel/functions` está disponible se usa su `waitUntil`, y si no, se ejecuta directamente sin bloquear la respuesta. La respuesta es `200 { received: true }` (o el status de firma) y no espera a la finalización de handlers/sync.
- **SP3.5** `fireWebhooks` ejecuta primero `handleWebhooks` (sync de Stripe a FlexiCMS) y después el handler definido en `webhooks`: si es función se ejecuta para todos los eventos; si es objeto, se ejecuta `webhooks[event.type]` si es función. Los handlers reciben `{ config, event, flexicms, pluginConfig, req, stripe }` y pueden ser sync o async.
- **SP3.6** `handleWebhooks` replica a Payload: si `logs`, registra tipo e ID; deriva `resourceType = event.type.split('.')[0]` y `method = event.type.split('.').pop()`; busca `syncConfig` por `stripeResourceTypeSingular === resourceType`; `created`/`updated` llaman a `handleCreatedOrUpdated`, `deleted` a `handleDeleted`, otros métodos no hacen nada.
- **SP3.7** `handleCreatedOrUpdated` replica a Payload: si `event.data.object.object !== resourceType` (cambio anidado) registra y omite; si es top-level busca documento local por `stripeID equals` (`limit: 1`, `pagination: false`); construye `syncedData` con `getSyncedFields` source `stripe` y añade `skipSync: true` + `stripeID`; si existe actualiza; si no existe:
  - en colección `auth`: si el objeto Stripe tiene email, busca por `email equals` y si existe actualiza ese documento (logueando); si no hay email, registra error; si no encuentra por email, crea documento con `password = randomUUID()` (equivale al `uuid()` de Payload), `passwordConfirm = password`, `disableVerificationEmail: true`;
  - en colección no auth: crea con el mismo payload que Payload (`syncedData` + `password`/`passwordConfirm`; FlexiCMS descarta campos desconocidos al persistir) y `disableVerificationEmail: undefined`;
  - los errores de update/create se capturan y registran si `logs` está activo (no se relanza el error desde el webhook).
- **SP3.8** `handleDeleted` replica a Payload: si el objeto del evento no coincide con `resourceType` registra y omite; busca por `stripeID` y si existe invoca `delete` local (el afterDelete puede intentar borrar en Stripe y fallar de forma segura, comportamiento conocido de Payload); errores capturados y registrados si `logs`.

### SP4 — Sync bidireccional

- **SP4.1** `sync` acepta entradas `{ collection, fields, stripeResourceType, stripeResourceTypeSingular }`; solo se aplica a colecciones cuyo slug coincide con `sync.collection`. No crea colecciones ni valida mappings inexistentes con errores de config adicionales (Payload simplemente compone los campos/hooks en la colección que coincide).
- **SP4.2** Para cada colección con sync añade al final exactamente los campos de Payload:
  - `stripeID`: `text`, label `Stripe ID`, access `create`/`update` falsos, `saveToJWT: true`, `admin: { position: 'sidebar', readOnly: true }`.
  - `skipSync`: `checkbox`, label `Skip Sync`, access `create`/`update` falsos, `admin: { position: 'sidebar', readOnly: true }`.
  - `docUrl`: `type: 'ui'`, `admin.position: 'sidebar'`; en FlexiCMS usa `admin.link` declarativo con `valuePath: 'stripeID'`, `hrefPrefix: https://dashboard.stripe.com/${isTestKey ? 'test/' : ''}${stripeResourceType}/` y label `View in Stripe`, equivalentes al `LinkToDoc` de Payload.
- **SP4.3** Compone hooks conservando los existentes (al final): `beforeValidate: createNewInStripe`, `beforeChange: syncExistingWithStripe`, `afterDelete: deleteFromStripe`.
- **SP4.4** `createNewInStripe` replica a Payload en `beforeValidate`:
  - con `NODE_ENV === 'test'` asigna `dataRef.stripeID = 'test'` y retorna;
  - si `data.skipSync` es truthy, loguea bypass y no hace nada más;
  - en caso contrario inicializa `dataRef.skipSync = false`, busca sync por colección y mapea campos con `getSyncedFields({ data: dataRef, fields, source: 'payload' })`;
  - en `operation === 'update'` sin `stripeID`: crea recurso Stripe con los campos mapeados; en éxito setea `stripeID = stripeResource.id` y `skipSync = true`; en error solo lo registra si `logs` (no relanza);
  - en `operation === 'create'`: crea recurso Stripe; en éxito setea `stripeID` y `skipSync = true`; en error lanza `Failed to create new '<resource>' resource in Stripe: <msg>`.
- **SP4.5** `syncExistingWithStripe` replica a Payload en `beforeChange`: si `NODE_ENV !== 'test'` y `!data.skipSync`, en `operation === 'update'` mapea campos con source `payload`; si no hay `stripeID` registra error y omite; si hay, llama `stripe[resourceType].update(stripeID, syncedFields)` y en error lanza `Failed to sync document with ID: '<id>' to Stripe: <msg>`. Siempre termina con `data.skipSync = false` y retorna `data`.
- **SP4.6** `deleteFromStripe` replica a Payload en `afterDelete`: si `NODE_ENV !== 'test'` y hay sync para la colección, llama `stripe[resourceType].retrieve(doc.stripeID)`; si existe llama `del(doc.stripeID)`; si no lo encuentra loguea skip; en error lanza `Failed to delete Stripe document with ID: '<id>': <msg>`.
- **SP4.7** `deepen` y `getSyncedFields` son port fiel de Payload: leen solo propiedades propias top-level del objeto (`Object.hasOwn`) y construyen el objeto destino con dot notation; `deepen` rechaza únicamente segmentos `__proto__` con `Invalid field path.` y define propiedades propias seguras (`setOwnProperty`) para no contaminar prototipos ni leer getters heredados; claves `constructor`/`prototype` se permiten como propiedades propias.
- **SP4.8** Los hooks usan el SDK Stripe directamente con `apiVersion: '2022-08-01'` en cada llamada, igual que Payload. Los mensajes de error de hooks se exponen como `APIError` de FlexiCMS (misma semántica que `APIError` de Payload).

### SP5 — Admin

- **SP5.1** El link `docUrl` se renderiza con el componente Svelte existente de `type: 'ui'` y `admin.link`, abriendo solo HTTPS construido con `stripeID` codificado y ofreciendo copiar el enlace; no usa React ni código cliente de Payload.
- **SP5.2** `stripeID` y `skipSync` son de solo lectura en Admin y sus access `create`/`update` se evalúan como `false` (protegidos frente a escrituras de clientes), igual que Payload.

### SP6 — Integración HTTP

- **SP6.1** Las rutas `/api/stripe/rest` y `/api/stripe/webhooks` deben poder alcanzar los custom endpoints de config a través del middleware de Astro/FlexiCMS sin ser rechazadas como `Unknown collection`.
- **SP6.2** `stripePlugin` no rompe la config del template (`templates/basic`) y el typecheck/build del monorepo sigue pasando.

### SP7 — Verificación y documentación

- **SP7.1** Tests offline en Vitest cubren: sanitización REST y registro de endpoints, `stripeProxy`, handler REST (401/403/400/500/200/404), firma y despacho asíncrono de webhooks, `handleWebhooks`/upsert/delete/auth, hooks `createNewInStripe`/`syncExistingWithStripe`/`deleteFromStripe`, `deepen`/`getSyncedFields`, campos Admin y link, y ausencia de secretos en config/respuestas.
- **SP7.2** El README del plugin documenta las opciones exactas, endpoints, REST proxy con allowlist/access, webhooks asíncronos y `waitUntil`, `stripeProxy`, sync, campos generados y límites.
- **SP7.3** `specs/README.md`, `spec.md`, `plan.md` y `tasks.md` reflejan el estado con evidencia de tests/rutas.

## Criterios de aceptación (Definition of Done)

- [x] `@flexicms/plugin-stripe` exporta `stripePlugin`, `stripeProxy` y el subpath `./types` con los tipos de Payload.
- [x] Opciones, sanitización REST, registro de endpoints y campos/hooks de sync replican Payload 3.x.
- [x] `/api/stripe/rest` replica estados 401/403/400/500, allowlist exacta, access por defecto Admin y respuesta del proxy (incluido 404 con `{ status, message }`).
- [x] `/api/stripe/webhooks` verifica firma raw, responde como Payload y despacha handlers/sync de forma asíncrona con `waitUntil` opcional.
- [x] `stripeProxy` replica el comportamiento de éxito/error/validación de Payload.
- [x] Sync local↔Stripe, auth, `skipSync` y mappings (`deepen`/`getSyncedFields`) replican Payload.
- [x] Link Admin `docUrl` se renderiza con Svelte/UI field y campos gestionados quedan protegidos.
- [x] Las rutas `/api/stripe/*` son alcanzables por HTTP a través del middleware (test de regresión de middleware).
- [x] Tests offline (35/35), typechecks de paquete/astro/template y build del template pasan sin credenciales Stripe; la suite central completa no bloquea por depender de Mongo live y tener fallos preexistentes ajenos (upload-field).
- [x] README, spec/plan/tasks y `specs/README.md` actualizados con evidencia.

## Fuera de alcance

- Componentes React/Admin de Payload (`LinkToDoc` React); FlexiCMS renderiza el link con su campo UI Svelte declarativo.
- Colas/jobs propios, deduplicación persistente, reintentos internos o garantías de background ejecución más allá del `waitUntil` opcional de `@vercel/functions`.
- Recursos Stripe distintos de `customers`/`products` en `sync` (mismo límite que Payload 3.x).
- UI de carrito/checkout o validación de precios/líneas; el proxy/helper no valida lógica de negocio.
- GraphQL.
