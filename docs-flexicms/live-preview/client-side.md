# Live Preview — modo client-side

El Admin envía el **estado del formulario sin guardar** (debounceado con el mismo intervalo que autosave). El frontend mergea ese estado sobre `initialData` y repopula relationships/uploads vía REST, sin guardar nada.

## Hook Svelte 5

```svelte
<!-- src/components/LivePreviewPost.svelte -->
<script lang="ts">
  import { useLivePreview } from '@flexicms/live-preview/svelte';

  let { serverURL, initialData } = $props();
  const preview = useLivePreview({ serverURL, initialData, depth: 1 });
</script>

{#if preview.isLoading}<p>Loading…</p>{/if}
<h1>{String(preview.data.title ?? 'Untitled')}</h1>
```

```astro
---
// src/pages/website/posts/[slug].astro — ruta real draft-aware; el funnel
// /preview redirige aquí con ?draft=true y el hook mergea el form state.
import { getFlexicms } from '@flexicms/core/flexi';
import LivePreviewPost from '../../components/website/LivePreviewPost.svelte';

const draftMode = Astro.url.searchParams.get('draft') === 'true';
const user = Astro.locals.user ?? null;
const depth = 1; // debe coincidir con el depth del hook
const result = await getFlexicms().find({
  collection: 'posts',
  where: { slug: { equals: Astro.params.slug } },
  limit: 1,
  depth,
  ...(draftMode && user ? { user, overrideAccess: false } : {}),
});
const doc = result.docs[0];
if (!doc) return new Response('Not found', { status: 404 });
---
<LivePreviewPost client:load serverURL={Astro.url.origin} initialData={doc} />
```

> **`depth` debe coincidir** con el de la petición inicial: si el hook pide más profundidad que la página, las relaciones vuelven como IDs y no se renderizan.

`serverURL` es el **origin del Admin** (destino del `postMessage` del handshake); en el ejemplo co-ubicado es `Astro.url.origin`.

> `initialData` acepta el tipo generado de la colección (`Posts`, etc.) sin necesidad de index signature: el componente de ejemplo es genérico y el hook relaja su constraint a `object`.

El Admin enviará siempre el **estado vivo del formulario** (`toBody()`), no el documento guardado: los cambios sin guardar se reflejan en el iframe sin recargar. `isLoading` arranca en `false` (`initialData` ya viene de SSR) y solo representa merges en curso — no se queda visible esperando un handshake que no llega.

`ready()` reenvía el handshake hasta que el Admin contesta (máx. ~5 s): el iframe puede cargar antes de que la isla del Admin instale su listener, y un `ready` único se perdería sin dejar nunca de enviar eventos. El cache de merges es **por suscripción**: cambiar de documento no arrastra los datos del anterior.

## API vanilla

`@flexicms/live-preview` expone la base framework-agnostic:

| Export | Uso |
| --- | --- |
| `ready({ serverURL })` | Handshake hacia el Admin. |
| `isLivePreviewEvent(event, serverURL)` / `isDocumentEvent(event, serverURL)` | Validan `event.origin` y el discriminador. |
| `subscribe({ callback, serverURL, initialData, depth?, apiRoute?, requestHandler? })` | Registra el listener; devuelve el handler. |
| `unsubscribe(handler)` | Da de baja el listener. |
| `handleMessage` / `resetCache` | Merge y cache de cambios sucesivos. |
| `mergeData` / `defaultCollectionPopulationRequestHandler` | Repopulate vía `POST /api/{col}/{id}` con `X-Flexicms-HTTP-Method-Override: GET`. |

```ts
import { ready, subscribe, unsubscribe } from '@flexicms/live-preview';

ready({ serverURL: window.location.origin });
const onMessage = subscribe({
  serverURL: window.location.origin,
  initialData: window.__INITIAL_DATA__,
  depth: 1,
  callback: (data) => console.log('live state', data),
});
// al desmontar: unsubscribe(onMessage)
```

## Formato del mensaje de estado

```ts
{
  type: 'flexicms-live-preview',
  version: 1,
  collection: 'posts', // o global
  id: '…',
  locale: 'es',
  data: { /* estado del formulario */ },
}
```

Los mensajes con origen distinto al `serverURL` se descartan. En el caso separado (frontend en otro dominio) hay que permitir CORS/credenciales y CSP `frame-ancestors` hacia el Admin.
