# Live Preview — modo server-side

El Admin emite un evento de documento después de cada **draft save, autosave o publish**. El frontend escucha el evento y refresca la ruta. Para que el refresco no haga parpadear el iframe (flash blanco de una recarga completa), la receta usa el [`ClientRouter`](https://docs.astro.build/en/guides/view-transitions/) de Astro: hace `fetch` de la página renderizada en servidor y sustituye el DOM sin recargar el documento, conservando estilos y el handshake con el Admin. Si prefieres una recarga completa, sustituye `navigate(...)` por `location.reload()` (funciona, pero se ve el flash entre documentos).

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
  import { navigate } from 'astro:transitions/client';
  import { ready, isDocumentEvent } from '@flexicms/live-preview';

  if (new URLSearchParams(window.location.search).get('draft') === 'true') {
    const serverURL = window.location.origin;
    ready({ serverURL }); // handshake hacia el Admin (iframe o popup)

    let refreshing = false;
    let pending = false;
    const refresh = () => {
      if (refreshing) {
        pending = true;
        return;
      }
      refreshing = true;
      const href = `${window.location.pathname}${window.location.search}`;
      void navigate(href, { history: 'replace' }).finally(() => {
        refreshing = false;
        if (pending) {
          pending = false;
          refresh();
        }
      });
    };

    window.addEventListener('message', (event) => {
      if (!isDocumentEvent(event, serverURL)) return;
      refresh(); // equivalente a router.refresh(); sin recargar el documento
    });
  }
</script>
```

El layout (o el `<head>` de la página) debe montar el router **solo en draft mode** para no alterar la navegación pública, y desactivar la animación de transición:

```astro
---
// src/layouts/Layout.astro
import { ClientRouter } from 'astro:transitions';
const { title = 'Astro', clientRouter = false } = Astro.props;
---
<html lang="en" transition:animate="none">
  <head>
    <title>{title}</title>
    {clientRouter && <ClientRouter fallback="swap" />}
  </head>
  <body><slot /></body>
</html>
```

```astro
<Layout title={title} clientRouter={draftMode}>...</Layout>
```

`ClientRouter` con `fallback="swap"` sustituye el DOM en todos los navegadores (sin animación), así que el iframe no pasa por una pantalla en blanco. `<html transition:animate="none">` desactiva el crossfade por defecto. Los scripts empaquetados se ejecutan una sola vez por visita, así que el listener de `message` sobre `window` sobrevive a los swaps; `navigate()` usa `history: 'replace'` porque la URL no cambia. Ventaja extra: la ruta se sigue renderizando en servidor con los datos guardados, sin cambiar el contrato del Admin.

> Alternativa sin `ClientRouter`: añadir en la página `@view-transition { navigation: auto; }` (cross-document view transitions nativas) y mantener `location.reload()`. En navegadores compatibles mantiene la captura de la página anterior mientras carga la nueva; en los que no, vuelve el flash. La receta con `ClientRouter` es la recomendada porque funciona en todos.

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
