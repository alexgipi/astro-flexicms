# Live Preview — modo server-side

El Admin emite un evento de documento después de cada **draft save, autosave o publish**. El frontend escucha el evento y refresca la ruta (en Astro: `location.reload()` o View Transitions / Client Router).

Habilita autosave con intervalo corto para que el refresco se sienta en vivo:

```ts
versions: {
  drafts: {
    autosave: { interval: 375 },
  },
}
```

## Receta en la página del frontend

```astro
---
// src/pages/website/[slug].astro — ruta real draft-aware; misma app Astro,
// sesión por cookie. El funnel /preview redirige aquí con ?draft=true.
import { getFlexicms } from '@flexicms/core/flexi';

const draftMode = Astro.url.searchParams.get('draft') === 'true';
const user = Astro.locals.user ?? null;
const locale = Astro.url.searchParams.get('locale') ?? undefined;

const result = await getFlexicms().find({
  collection: 'pages',
  where: { slug: { equals: Astro.params.slug } },
  limit: 1,
  ...(draftMode && user ? { draft: true, user, overrideAccess: false } : {}),
  ...(locale ? { locale } : {}),
});
const doc = result.docs[0];
if (!doc) return new Response('Not found', { status: 404 });
---

<h1>{String(doc.title ?? 'Untitled')}</h1>

<script>
  import { ready, isDocumentEvent } from '@flexicms/live-preview';

  if (new URLSearchParams(window.location.search).get('draft') === 'true') {
    const serverURL = window.location.origin;
    ready({ serverURL }); // handshake hacia el Admin (iframe o popup)

    window.addEventListener('message', (event) => {
      if (!isDocumentEvent(event, serverURL)) return;
      window.location.reload(); // equivalente a router.refresh()
    });
  }
</script>
```

`ready()` envía `{ type: 'flexicms-live-preview', version: 1, ready: true, mode: 'server' }` (el default) al `window.parent` del iframe o al `window.opener` del popup. El Admin solo envía eventos después del handshake y al origin de la URL resuelta; en modo server responde con un ACK mínimo (`ack: true`) y **no envía form state**: el refresco cuelga del guardado. Si la isla del Admin aún no ha hidratado cuando el iframe arranca, `ready()` se reenvía automáticamente hasta recibir la respuesta del Admin (máx. ~5 s).

> **Cambios de slug en borrador:** la URL del preview se re-resuelve tras el guardado (draft/autosave/publish), así que un slug nuevo genera una nueva ruta al guardar, no mientras se escribe. Las consultas con `draft: true` aplican el `where` al snapshot de versión (no a la fila publicada), por lo que `/<slug>?draft=true` encuentra el documento aunque el cambio de slug solo exista en el draft. Si la etiqueta de la página dice `Draft preview`, el documento está en borrador; tras publicar, la misma ruta muestra `Preview`.

`serverURL` es el **origin del Admin** (el destinatario del `postMessage`). En el ejemplo co-ubicado coincide con `window.location.origin`; si el frontend vive en otro dominio, pasa la URL del Admin y `isDocumentEvent` validará que el mensaje viene de ahí.

## Formato del evento de documento

```ts
{
  type: 'flexicms-document-event',
  version: 1,
  collection: 'pages', // o global: 'site'
  id: '…',
  locale: 'es',        // cuando hay localización
  action: 'draft' | 'autosave' | 'publish' | 'unpublish',
  data: { /* doc guardado */ },
}
```

Tras el evento el Admin vuelve a evaluar `admin.livePreview.url` en `POST /api/admin/live-preview/url` con el doc guardado: si la URL cambia, el iframe navega a la nueva; si no cambia, **el Admin no hace nada** — la recarga del contenido es responsabilidad de tu página (la receta de arriba). Es el mismo reparto que en Payload, donde `RefreshRouteOnSave` vive en el consumidor y el Admin nunca fuerza un reload del iframe (forzarlo provocaría un doble refresh con su correspondiente flash). Esto mantiene el panel sincronizado con rutas que dependen de `slug`/`locale`.
