# Spec Live Preview — Vista previa en vivo del frontend dentro del Admin

- **Referencia:** `docs/live-preview/` (overview/server/client/frontend de Payload). Máxima fidelidad en sintaxis, configuración y API pública; el bloque Next.js/React se reinterpretará para Astro/Svelte como desviación **interna**, nunca de contrato.
- **Ámbito:** `admin.livePreview` (raíz + overrides por colección/global), panel iframe con toolbar y breakpoints en la vista de edición, protocolo `window.postMessage` con handshake `ready` en sus dos modos (server-side: eventos de documento; client-side: form state sin guardar), paquete `@flexicms/live-preview` (base vanilla + hook Svelte 5) y docs de usuario. El botón/enlace "Preview" es la spec hermana [`../admin/preview/`](../admin/preview/).
- **Última actualización:** 2026-12-13
- **Estado:** 📐 Propuesta; pendiente de implementación.
- **Relacionado:** [`../admin/preview/`](../admin/preview/) (hermana: enlace directo vs iframe en vivo), [`../versions/`](../versions/) (draft/autosave/publish y lecturas `draft: true`), [`../configuration/localization/`](../configuration/localization/) (`locale`), [`../authentication/`](../authentication/) (cookies `flexicms-token`), [`../admin/locked-documents/`](../admin/locked-documents/) (patrón de endpoint interno `/api/admin/*`).

## Contexto y decisiones

Live Preview renderiza el frontend del usuario dentro del Admin (iframe) y lo mantiene sincronizado mientras se edita: sin guardar nada en el modo client-side, o tras cada draft save/autosave/publish en el server-side. FlexiCMS replica el contrato de Payload con estas decisiones propias:

1. **Fidelidad total en la superficie pública:** mismas opciones (`url`, `collections`, `globals`, `breakpoints`), misma semántica de merge de overrides root→entity, mismo toolbar (opción "Responsive" siempre disponible como default, breakpoints con `label`/`name`/`width`/`height`, redimensionado custom, abrir en ventana nueva), mismo renderizado condicional (`url` que devuelve `null` oculta el botón) y **los dos modos dentro del contrato** — nada se difiere a un hipotético V2.
2. **Paquete dedicado `@flexicms/live-preview`** (espejo de `@payloadcms/live-preview`): base vanilla con `ready`/`isDocumentEvent`/`isLivePreviewEvent`/`subscribe`/`unsubscribe` y, en subpath, el hook Svelte 5 espejo de `useLivePreview` (args `serverURL`/`initialData`/`depth`/`apiRoute`, retorno `{ data, isLoading }`). Payload necesita `-react`/`-vue` porque su ecosistema es múltiple; el ecosistema canónico de FlexiCMS es Svelte (el propio Admin), y la base vanilla cubre cualquier página `.astro` sin framework, igual que el DIY que Payload documenta para frameworks sin hook oficial.
3. **La función `url` se evalúa en servidor** (no es serializable) vía endpoint interno `POST /api/admin/live-preview/url` — desviación interna exigida por las islas Svelte; la API pública no cambia. Misma mecánica que `admin/preview/` con endpoint propio: cada spec es dueña de su semántica.
4. **El emisor de eventos vive en la isla de edición** (`DocForm`/`GlobalView`): eventos document-level tras draft save/autosave/publish (server-side) y form state debounceado (client-side). Siempre tras handshake `ready` del otro lado y **solo al origin del iframe** (derivado de la URL resuelta, que es config de confianza del usuario).
5. **Server-side sin `router.refresh()`:** el equivalente Astro es recargar la ruta del iframe (`location.reload()` o View Transitions/Client Router si el usuario los usa). Se documenta la receta DIY igual que Payload (escuchar `isDocumentEvent` → refresh), junto con su misma recomendación de autosave con intervalo corto para que el refresco se sienta vivo.
6. **Client-side:** el paquete base mergea el form state recibido sobre `initialData` y repopula relationships/uploads vía REST con el `depth` de la petición inicial (misma mecánica y mismas notas de troubleshooting de `depth` que la referencia). Framework-agnostic; el hook Svelte solo envuelve.
7. **Caso canónico co-ubicado:** en FlexiCMS el frontend suele vivir en el mismo proyecto Astro (`templates/basic`); mismo origen, las cookies fluyen y no hay CORS. El caso separado se documenta (validación de origin, CSP `frame-ancestors`, cookies cross-site) sin añadir runtime nuevo.
8. GraphQL no existe en FlexiCMS; nada de la referencia aplica al respecto.

## Requisitos

### R1 — Configuración

- **R1.1** `AdminConfig.livePreview?: LivePreviewConfig` en el admin raíz (`packages/core/src/flexi/types.ts`).
- **R1.2** `LivePreviewConfig`: `{ url: string | LivePreviewUrlFunction; collections?: string[]; globals?: string[]; breakpoints?: LivePreviewBreakpoint[] }`.
- **R1.3** Overrides: `CollectionAdmin.livePreview` y admin de Global aceptan el mismo shape (sin `collections`/`globals`), **fusionados root→entity** con prevalencia del entity (parity con Payload).
- **R1.4** `LivePreviewUrlFunction: ({ data, locale?, collectionConfig?, globalConfig?, req }) => string | null | Promise<string | null>`; `req` expone `req.flexicms` (Local API) igual que hooks/access.
- **R1.5** `LivePreviewBreakpoint`: `{ label: string; name: string; width: number; height: number }`. La opción "Responsive" (100%×100%) siempre está disponible y es el default inicial, sin configuración (parity).
- **R1.6** Solo colecciones/globals listados (o con override propio) muestran el botón.
- **R1.7** Validación en `validateConfig` (`flexi/config-helpers.ts`): shapes, slugs existentes, breakpoints con `label`/`name` y enteros positivos, `url` función o string.

### R2 — Resolución de URL (endpoint interno)

- **R2.1** `POST /api/admin/live-preview/url`, auth obligatoria (middleware `/api/admin/*` existente). Body: `{ collection?: string; global?: string; id?: string | number; doc: Record<string, unknown>; locale?: string }`; exactamente uno de `collection`/`global`.
- **R2.2** Respuesta `{ url: string | null }`. `404` si el slug no existe o no tiene livePreview habilitado; `400` si el shape es inválido.
- **R2.3** La función de config nunca se serializa al cliente; el endpoint es la única vía de re-evaluación.
- **R2.4** URL relativa resuelta contra el origin al montar el iframe; absoluta tal cual. `null`/error de la función → botón/panel ocultos con warning en log, sin romper la edición.
- **R2.5** Registrado con `injectRoute` en `packages/astro/src/injector/api.ts` (sin inyección no se monta en la app del consumidor).

### R3 — Panel del Admin (isla Svelte)

- **R3.1** Botón "Live Preview" en `DocForm` (colecciones) y `GlobalView` (globals) de entidades habilitadas; convive con el botón "Preview" (enlace directo) de `admin/preview/` cuando ambas configs existen.
- **R3.2** El toggle abre el panel dentro de la isla: iframe con la URL resuelta + toolbar (Responsive default, breakpoints configurados, inputs de redimensionado, abrir en ventana nueva).
- **R3.3** Ventana nueva: `window.open` de la misma URL; los eventos se envían también al handle abierto (parity con el breakout de Payload); cerrar la ventana reabre el iframe.
- **R3.4** En cada evento se re-resuelve la URL: si cambió, el iframe navega; si no, se recarga.
- **R3.5** Toolbar y labels i18n en `en`/`es`/`ca`/`fr`.

### R4 — Protocolo server-side (eventos de documento)

- **R4.1** Tras cada **draft save, autosave o publish**, el Admin emite un evento document-level `{ type, collection|global, id, locale, data }` al iframe/ventana, solo tras haber recibido el handshake `ready` del frontend.
- **R4.2** Handshake `ready` desde el helper del frontend (mismo mecanismo del paquete base); el Admin re-envía el estado actual al recibirlo.
- **R4.3** Guidance documentada (parity): habilitar autosave con intervalo corto para que el refresco se sienta en vivo; el modo server-side refresca al guardar, no por cada tecla.

### R5 — Protocolo client-side (form state sin guardar)

- **R5.1** El Admin emite el estado del formulario **debounceado** (cambios sin guardar) a los frontends client-side tras handshake; misma política de origin que R4.
- **R5.2** El paquete base mergea el dato recibido sobre `initialData` y repopula relationships/uploads vía REST (`/api/{col}/{id}` con `depth` y `locale`), devolviendo `{ data, isLoading }`.
- **R5.3** El `depth` del helper debe coincidir con el de la petición inicial (misma nota de troubleshooting que la referencia).

### R6 — Paquete `@flexicms/live-preview`

- **R6.1** Base vanilla (espejo de `@payloadcms/live-preview`): `ready`, `isDocumentEvent`, `isLivePreviewEvent`, `subscribe`, `unsubscribe`.
- **R6.2** Subpath `@flexicms/live-preview/svelte` con hook Svelte 5 espejo de `useLivePreview`: args `serverURL`, `initialData`, `depth?`, `apiRoute?` (default `/api`); retorno `{ data, isLoading }`.
- **R6.3** Receta server-side DIY documentada (equivalente de `RefreshRouteOnSave`): escuchar `isDocumentEvent` → refresh de la ruta (reload/View Transitions en Astro).
- **R6.4** Todos los helpers validan `event.origin` contra el `serverURL` antes de consumir cualquier dato.

### R7 — Seguridad

- **R7.1** El Admin hace `postMessage` solo al origin del iframe/ventana cargada (derivado de la URL resuelta).
- **R7.2** El form state sin guardar (client-side) nunca viaja a un origin distinto del iframe activo.
- **R7.3** Docs de usuario: CSP `frame-ancestors` para el Admin que embebe el frontend, y cookies cross-site/CORS para el caso separado.

### R8 — Documentación de usuario y verificación

- **R8.1** `docs-flexicms/live-preview/` (overview, server-side con receta reload/View Transitions, client-side con hook Svelte) y ejemplo runnable co-ubicado en `templates/basic` con **ambos modos**.
- **R8.2** Cobertura: unit de config, tests del paquete (merge/repopulate/origin/handshake) y `test/astro/ssr/live-preview-admin.spec.ts` (botón, panel, toolbar, emisores, rutas inyectadas).
- **R8.3** Script `pnpm test:live-preview` en verde, typecheck de core/astro/live-preview y build de `templates/basic`.

## Definition of Done

- [ ] R1: `livePreview` tipado (raíz + overrides merge root→entity) y validado. Evidencia: `packages/core/src/flexi/types.ts`, `packages/core/src/flexi/config-helpers.ts`, unit spec.
- [ ] R2: `POST /api/admin/live-preview/url` con auth, shape validado e inyección. Evidencia: endpoint + `injector/api.ts` + tests HTTP.
- [ ] R3: botón + panel iframe + toolbar (Responsive/breakpoints/ventana nueva) en `DocForm`/`GlobalView`. Evidencia: componentes Svelte + SSR spec.
- [ ] R4: eventos document-level tras save/autosave/publish con handshake `ready`. Evidencia: emisores en la isla + tests del paquete.
- [ ] R5: client-side con merge sobre `initialData` y repopulate `depth`. Evidencia: `packages/live-preview` + tests.
- [ ] R6: `@flexicms/live-preview` (base + subpath Svelte) espejo de la API de Payload. Evidencia: paquete + tests.
- [ ] R7: validación de origin en ambos extremos y docs de CSP/cookies. Evidencia: código + `docs-flexicms/live-preview/`.
- [ ] R8: `docs-flexicms/live-preview/`, ejemplo `templates/basic` con ambos modos, `pnpm test:live-preview`, typecheck y build en verde; `spec.md`/`plan.md`/`tasks.md`/`specs/README.md` actualizados en el mismo commit.

## Fuera de alcance

- El botón/enlace "Preview" (spec hermana `admin/preview/`); ambas conviven pero no comparten runtime más allá del patrón de endpoint.
- El draft-mode del consumidor (`previewSecret`/cookie) — patrón de `docs-flexicms/admin/preview.md`.
- Hooks oficiales React/Vue (Svelte es el ecosistema canónico de FlexiCMS; la base vanilla permite DIY en cualquier framework, como Payload).
- Custom components de los slots del edit view (`previewButton` etc., `docs/custom-components/edit-view`): llegan con la spec de custom views.
- GraphQL (FlexiCMS no expone GraphQL).

## Decisiones y límites

- Fidelidad confirmada por decisión explícita: **los dos modos (server-side y client-side) entran en el contrato**; no hay V2 diferido del client-side.
- Desviaciones internas documentadas, no de API pública: endpoint interno para evaluar `url`, emisor en la isla de edición, reload/View Transitions como equivalente funcional de `router.refresh()`.
- El panel vive dentro de la isla de edición (donde están el form state y los eventos de guardado); no se crea una isla raíz nueva ni se simula una app React única.
- El `data` del evento y del `url` fn es el doc guardado en server-side y el estado del formulario en client-side (misma distinción que la referencia).
- La URL resuelta es config de confianza del usuario: FlexiCMS no la restringe, pero el `postMessage` se limita a su origin y el helper del frontend valida el origin del Admin antes de consumir nada.
