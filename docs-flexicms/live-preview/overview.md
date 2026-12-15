# Live Preview

Live Preview muestra el frontend del sitio **dentro del Admin**, en un panel Lateral que sigue editando el documento sin salir de la vista de edición. No confundir con [Preview](../../admin/preview.md), que es un enlace directo a una pestaña nueva.

## Configuración

```ts
// flexicms.config.ts
import { defineConfig } from '@flexicms/astro';

export default defineConfig({
  admin: {
    livePreview: {
      url: ({ data, locale, collectionConfig, globalConfig, req }) => {
        // Misma ruta funnel que `admin.preview` (estilo Payload /next/preview):
        // el funnel valida la sesión y redirige a la ruta real con ?draft=true.
        if (!data.slug) return null;
        void collectionConfig; void globalConfig; void req;
        const params = new URLSearchParams({ path: `/${String(data.slug)}` });
        if (locale) params.set('locale', locale);
        return `/preview?${params.toString()}`;
      },
      collections: ['pages'],
      globals: ['site'],
      breakpoints: [
        { label: 'Mobile', name: 'mobile', width: 375, height: 812 },
        { label: 'Tablet', name: 'tablet', width: 768, height: 1024 },
      ],
    },
  },
});
```

| Opción | Descripción |
| --- | --- |
| `url` | String o función evaluada **en servidor**. Devuelve `null` para ocultar el panel. Recibe `data`, `locale?`, `collectionConfig?`, `globalConfig?`, `req` (con `req.flexicms`) y `token`. |
| `collections` / `globals` | Slugs que muestran el botón en la barra de acciones. |
| `breakpoints` | `{ label, name, width, height }`. "Responsive" (100%×100%) siempre está disponible y es el default; cambiar los inputs de tamaño pasa a "Custom". |

Cada colección o global puede declarar `admin.livePreview` como `true`, `false` o un objeto con `url`/`breakpoints`. El override se fusiona con la config raíz con prevalencia del entity:

```ts
{
  slug: 'posts',
  admin: {
    livePreview: {
      url: ({ data, locale }) => generatePreviewPath({ collection: 'posts', slug: String(data.slug ?? ''), locale }),
      breakpoints: [{ label: 'Mobile', name: 'mobile', width: 375, height: 812 }],
    },
  },
}
```

`false` deshabilita el panel aunque el slug esté listado en la raíz.

## Toolbar del panel

- **Responsive / breakpoint / Custom**: menú desplegable (floating-ui) con los breakpoints configurados. Los inputs de ancho y alto aplican el tamaño al iframe; al modificarlos el label pasa a "Custom".
- **Zoom**: 25%–200%, aplicado como `transform: scale()` sobre el iframe.
- **Abrir en ventana nueva**: abre **la misma URL** del iframe en un popup. Mientras el popup está abierto el panel inline se desmonta y el formulario recupera su layout normal, pero el botón del toggle sigue marcado como activo. Al cerrar el popup vuelve el panel inline. Al navegar dentro del Admin o cerrar la pestaña se cierra el popup.

## Modos de sincronización

- [Server-side](./server-side.md): eventos de documento tras save/autosave/publish; el frontend recarga la ruta.
- [Client-side](./client-side.md): estado del formulario sin guardar; el frontend mergea los datos y repopula relaciones vía REST.

Ambos modos pueden convivir en el mismo proyecto (el ejemplo de `templates/basic` usa `pages` para server-side y `posts` para client-side). El iframe y el enlace [Preview](../../admin/preview.md) comparten la **misma ruta funnel** `/preview` (como Payload con `/next/preview`): el funnel valida la sesión y redirige a la ruta real con `?draft=true`; el modo de sincronización lo decide la página real (reload tras evento o hook con form state).

## Seguridad

El Admin hace `postMessage` **solo al origin de la URL resuelta**; los helpers del paquete validan `event.origin` contra `serverURL` antes de consumir nada. Para un frontend separado, documenta CSP `frame-ancestors` y cookies cross-site/CORS; en el caso co-ubicado (mismo proyecto Astro) las cookies fluyen y no hay CORS.
