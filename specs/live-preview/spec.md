# Spec Live Preview — Vista previa en vivo del frontend dentro del Admin

- **Referencia:** `docs/live-preview/` (overview/server/client/frontend de Payload). Máxima fidelidad en sintaxis, configuración y API pública; el bloque Next.js/React se reinterpretará para Astro/Svelte como desviación **interna**, nunca de contrato.
- **Ámbito:** `admin.livePreview` (raíz + overrides por colección/global), panel iframe con toolbar y breakpoints en la vista de edición, protocolo `window.postMessage` con handshake `ready` en sus dos modos (server-side: eventos de documento; client-side: form state sin guardar), paquete `@flexicms/live-preview` (base vanilla + hook Svelte 5) y docs de usuario. El botón/enlace "Preview" es la spec hermana [`../admin/preview/`](../admin/preview/).
- **Última actualización:** 2026-12-17
- **Estado:** ✅ Implementado y verificado (Fases 0–6; correcciones de R3.4/R4/R5/R6 del 2026-12-15; enmiendas del 2026-12-17: R5.1 form state inmediato en client-side y sin emisión en server-side, R4.3/R6.3 server-side sin flash con `ClientRouter` + `navigate()`).
- **Relacionado:** [`../admin/preview/`](../admin/preview/) (hermana: enlace directo vs iframe en vivo), [`../versions/`](../versions/) (draft/autosave/publish y lecturas `draft: true`), [`../configuration/localization/`](../configuration/localization/) (`locale`), [`../authentication/`](../authentication/) (cookies `flexicms-token`), [`../admin/locked-documents/`](../admin/locked-documents/) (patrón de endpoint interno `/api/admin/*`).

## Contexto y decisiones

Live Preview renderiza el frontend del usuario dentro del Admin (iframe) y lo mantiene sincronizado mientras se edita: sin guardar nada en el modo client-side, o tras cada draft save/autosave/publish en el server-side. FlexiCMS replica el contrato de Payload con estas decisiones propias:

1. **Fidelidad total en la superficie pública:** mismas opciones (`url`, `collections`, `globals`, `breakpoints`), misma semántica de merge de overrides root→entity, mismo toolbar (opción "Responsive" siempre disponible como default, breakpoints con `label`/`name`/`width`/`height`, redimensionado custom, abrir en ventana nueva), mismo renderizado condicional (`url` que devuelve `null` oculta el botón) y **los dos modos dentro del contrato** — nada se difiere a un hipotético V2.
2. **Paquete dedicado `@flexicms/live-preview`** (espejo de `@payloadcms/live-preview`): base vanilla con `ready`/`isDocumentEvent`/`isLivePreviewEvent`/`subscribe`/`unsubscribe` y, en subpath, el hook Svelte 5 espejo de `useLivePreview` (args `serverURL`/`initialData`/`depth`/`apiRoute`, retorno `{ data, isLoading }`). Payload necesita `-react`/`-vue` porque su ecosistema es múltiple; el ecosistema canónico de FlexiCMS es Svelte (el propio Admin), y la base vanilla cubre cualquier página `.astro` sin framework, igual que el DIY que Payload documenta para frameworks sin hook oficial.
3. **La función `url` se evalúa en servidor** (no es serializable) vía endpoint interno `POST /api/admin/live-preview/url` — desviación interna exigida por las islas Svelte; la API pública no cambia. Misma mecánica que `admin/preview/` con endpoint propio: cada spec es dueña de su semántica.
4. **El emisor de eventos vive en la isla de edición** (`DocForm`/`GlobalView`): eventos document-level tras draft save/autosave/publish (server-side) y form state por cambio, coalescido a `requestAnimationFrame` (client-side). Siempre tras handshake `ready` del otro lado y **solo al origin del iframe** (derivado de la URL resuelta, que es config de confianza del usuario).
5. **Server-side sin `router.refresh()`:** el equivalente Astro es refrescar la ruta renderizada en servidor; la receta recomendada usa `ClientRouter` + `navigate()` para sustituir el DOM sin flash (con `location.reload()` como fallback DIY documentado), igual que Payload recomienda autosave con intervalo corto para que el refresco se sienta vivo.
6. **Client-side:** el paquete base mergea el form state recibido sobre `initialData` y repopula relationships/uploads vía REST con el `depth` de la petición inicial (misma mecánica y mismas notas de troubleshooting de `depth` que la referencia). Framework-agnostic; el hook Svelte solo envuelve.
7. **Caso canónico co-ubicado:** en FlexiCMS el frontend suele vivir en el mismo proyecto Astro (`templates/basic`); mismo origen, las cookies fluyen y no hay CORS. El caso separado se documenta (validación de origin, CSP `frame-ancestors`, cookies cross-site) sin añadir runtime nuevo.
8. GraphQL no existe en FlexiCMS; nada de la referencia aplica al respecto.
9. **URL compartida con `admin.preview` (corrección 2026-12-15):** el ejemplo replica el patrón `/next/preview` de Payload — `admin.livePreview.url` y `admin.preview` generan la misma URL (`templates/basic/src/utilities/generatePreviewPath.ts`) hacia el funnel único `templates/basic/src/pages/website/preview.astro`, que valida la sesión y redirige a la ruta real con `?draft=true`. Los dos modos viven en las rutas reales draft-aware (`[slug].astro` con reload server-side; `posts/[slug].astro` con el hook client-side), no en rutas dedicadas `live-preview/*` (retiradas junto con `preview/[id].astro`, que 404-eaba).
10. **Serialización del `postMessage` (corrección 2026-12-15):** el form state de las islas Svelte 5 son proxies de `$state` profundos que el structured clone de `postMessage` no puede serializar (`DataCloneError`: el evento nunca llegaba al iframe). `post()` pasa los datos por `toCloneableData` (`packages/astro/src/lib/live-preview-clone.ts`): copia plana profunda que desenvuelve proxies leyendo sus traps, preserva `File`/`Blob`/`Date`/`RegExp` tal cual (postMessage los clona nativamente) y descarta funciones; implementación propia sin depender de `snapshot` de `svelte` porque ese export no existe en el entry SSR/Node y este módulo se importa durante el SSR de las islas.
11. **Sin reload forzado del iframe (enmienda R3.4, 2026-12-15):** el Admin nunca fuerza `iframe.src` tras un evento de documento — la página del iframe se refresca a sí misma con la receta R6.3, igual que `RefreshRouteOnSave` en Payload. El reload forzado original provocaba un **doble refresh** (el del Admin + el de la propia página) y su flash visible en cada save/autosave.
12. **Estado vivo, handshake robusto y cache aislada (enmienda R4/R5/R6, 2026-12-15):** `sendFormState()` usa el estado del formulario (`toBody()`), nunca el doc guardado (`current`), que estaba congelado en los valores iniciales; `sendDocumentEvent()` sigue usando el doc persistido (refrescado post-save). `ready()` reenvía el handshake hasta recibir ACK (la isla del Admin puede hidrar después de que el iframe cargue) y el cache de merges es por suscripción (un `previousData` de módulo filtraba el estado entre documentos). `isLoading` arranca en `false`: no hay petición pendiente en el mount. Los tipos del hook/componente aceptan los tipos generados de la colección (`Posts`) sin index signature.
13. **Form state en tiempo real y modo en el handshake (enmienda R5.1, 2026-12-17):** el `ready` declara `mode: 'client' | 'server'` (default `server`). En `client` el emisor envía el form state en cada cambio coalescido con `requestAnimationFrame`, sin debounce y sin `reResolve()` (la ruta no depende de campos sin guardar; un slug nuevo se resuelve al guardar); en `server` el emisor solo hace ACK (`ack: true`) al handshake y no emite form state — el refresco cuelga del autosave/save. El receptor cachea relaciones por `endpoint|depth|locale` por suscripción y descarta merges obsoletos por secuencia.
14. **Server-side sin flash (enmienda R4.3/R6.3, 2026-12-17):** `location.reload()` en el evento de documento provoca una navegación completa del iframe con pantalla en blanco. La receta recomendada monta `<ClientRouter fallback="swap" />` (solo en draft mode) con `<html transition:animate="none">` y llama a `navigate()` de `astro:transitions/client` con la misma URL y `history: 'replace'`: el HTML se re-renderiza en servidor y sustituye el DOM sin recargar el documento, conservando estilos y handshake. `location.reload()` queda como fallback documentado.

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
- **R3.4** En cada evento se re-resuelve la URL: si cambió, el iframe navega; si no cambió, el Admin **no actúa** — el refresh del contenido es responsabilidad del frontend con la receta R6.3 (parity con Payload: `RefreshRouteOnSave` vive en el consumidor; el Admin nunca fuerza un reload del iframe). *Enmienda 2026-12-15: la versión original ("si no, se recarga") forzaba `iframe.src` tras cada save/autosave y, sumado al reload de la propia página al recibir el evento, provocaba un doble refresh con flash visible en el iframe.*
- **R3.5** Toolbar y labels i18n en `en`/`es`/`ca`/`fr`.
- **R3.6** Modo popup: mientras la ventana externa está abierta, el toggle sigue activo (`aria-pressed`/label de salida), pero `live-preview-window` no se renderiza y `collection-edit--is-live-previewing` no se aplica (el formulario recupera su layout normal: varias columnas y sidebar con gutter). Si `window.open` devuelve `null` (bloqueo), se conserva el panel inline y el enlace mantiene su fallback.
- **R3.7** Detección de cierre: se vigila `WindowProxy.closed` (único método fiable cuando el popup navega a otro origin) y, al cerrarse, se re-monta el panel inline y se re-aplica la clase. El watcher vive en la isla dueña (`DocForm`), no en el panel, para que siga activo mientras el panel está desmontado.
- **R3.8** Sin ventanas huérfanas (mejora sobre Payload): `beforeunload` del Admin cierra el popup abierto al navegar o cerrar la pestaña, y apagar el toggle desde la barra de acciones lo cierra también. La preferencia persistida se restaura en modo inline: el popup no se reabre tras recargar.

### R4 — Protocolo server-side (eventos de documento)

- **R4.1** Tras cada **draft save, autosave o publish**, el Admin emite un evento document-level `{ type, collection|global, id, locale, data }` al iframe/ventana, solo tras haber recibido el handshake `ready` del frontend.
- **R4.2** Handshake `ready` desde el helper del frontend (mismo mecanismo del paquete base); el Admin re-envía el estado actual al recibirlo.
- **R4.3** Guidance documentada (parity): habilitar autosave con intervalo corto para que el refresco se sienta en vivo; el modo server-side refresca al guardar, no por cada tecla. La receta recomendada usa `ClientRouter` + `navigate()` en vez de `location.reload()` para evitar el flash blanco del iframe.

### R5 — Protocolo client-side (form state sin guardar)

- **R5.1** El Admin emite el estado del formulario (cambios sin guardar) a los frontends client-side tras handshake, en cada cambio coalescido a un `requestAnimationFrame` (sin debounce ni re-resolución de URL); misma política de origin que R4. En modo server no se emite form state (solo ACK del handshake): el refresco cuelga de save/autosave.
- **R5.2** El paquete base mergea el dato recibido sobre `initialData` y repopula relationships/uploads vía REST (`/api/{col}/{id}` con `depth` y `locale`), devolviendo `{ data, isLoading }`.
- **R5.3** El `depth` del helper debe coincidir con el de la petición inicial (misma nota de troubleshooting que la referencia).

### R6 — Paquete `@flexicms/live-preview`

- **R6.1** Base vanilla (espejo de `@payloadcms/live-preview`): `ready`, `isDocumentEvent`, `isLivePreviewEvent`, `subscribe`, `unsubscribe`.
- **R6.2** Subpath `@flexicms/live-preview/svelte` con hook Svelte 5 espejo de `useLivePreview`: args `serverURL`, `initialData`, `depth?`, `apiRoute?` (default `/api`); retorno `{ data, isLoading }`.
- **R6.3** Receta server-side DIY documentada (equivalente de `RefreshRouteOnSave`): escuchar `isDocumentEvent` → refresh de la ruta (recomendado `ClientRouter` + `navigate()` con swap sin animación; `location.reload()` como fallback simple).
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

- [x] R1: `livePreview` tipado (raíz + overrides merge root→entity) y validado. Evidencia: `packages/core/src/flexi/types.ts`, `packages/core/src/flexi/config-helpers.ts` (`resolveLivePreviewConfig`, `validateLivePreview`), `test/core/unit/live-preview-config.unit.spec.ts`.
- [x] R2: `POST /api/admin/live-preview/url` con auth, shape validado e inyección. Evidencia: `packages/astro/src/pages/api/admin/live-preview/url.ts`, `injector/api.ts`, `packages/core/src/flexi/live-preview.ts`, `test/astro/ssr/live-preview-admin.spec.ts`.
- [x] R3: botón + panel iframe + toolbar (Responsive/breakpoints/zoom/ventana nueva) en `DocForm`/`GlobalView`, con URL compartida y modo popup (R3.6–R3.8). Evidencia: `LivePreview.svelte`, `LivePreviewPopup.svelte`, `DocForm.svelte`, `GlobalView.svelte`; SSR spec `test/astro/ssr/live-preview-admin.spec.ts`.
- [x] R4: eventos document-level tras save/autosave/publish con handshake `ready` y re-resolución de URL. Evidencia: `packages/astro/src/lib/live-preview-emitter.ts`, `ready.ts`/`isDocumentEvent.ts` del paquete, tests del paquete.
- [x] R5: client-side con merge sobre `initialData` y repopulate `depth`. Evidencia: `packages/live-preview/src/mergeData.ts` + `tests/live-preview.test.ts`, ejemplo `templates/basic/src/components/website/LivePreviewPost.svelte`.
- [x] R6: `@flexicms/live-preview` (base + subpath Svelte) espejo de la API de Payload. Evidencia: `packages/live-preview/src/index.ts`, `src/svelte/`, 7 tests en verde.
- [x] R7: validación de origin en ambos extremos y docs de CSP/cookies. Evidencia: `live-preview-emitter.ts`, `isLivePreviewEvent.ts`/`isDocumentEvent.ts`, `docs-flexicms/live-preview/{overview,server-side,client-side}.md`.
- [x] R8: `docs-flexicms/live-preview/`, ejemplo `templates/basic` con ambos modos, `pnpm test:live-preview` (8 + 36 tests), `pnpm test` (746 passed, 41 skipped), typecheck de core/astro/translations/live-preview/template y build del template en verde; `spec.md`/`plan.md`/`tasks.md`/`specs/README.md` actualizados.
- [x] Enmiendas 2026-12-15: sin reload forzado (R3.4), serialización del `postMessage`, form state vivo + handshake con reintentos + cache por suscripción + `isLoading` sin falso mount (R4/R5/R6). Evidencia: `live-preview-emitter.ts` (`getFormState`), `ready.ts`, `handleMessage.ts`/`subscribe.ts`, `useLivePreview.svelte.ts`, `LivePreviewPost.svelte`, tests en `packages/live-preview/tests/live-preview.test.ts` y `test/astro/ssr/live-preview-admin.spec.ts`.
- [x] Enmienda 2026-12-17 (R5.1): `ready({ mode })` declara client/server; emisor client-side sin debounce (rAF) y sin `reResolve` en form state, ACK mínimo y cero form state en server-side; cache de relaciones por suscripción y descarte de merges obsoletos. Evidencia: `packages/astro/src/lib/live-preview-emitter.ts`, `DocForm.svelte`/`GlobalView.svelte`, `packages/live-preview/src/{ready,mergeData,handleMessage,subscribe}.ts`, `useLivePreview.svelte.ts`, tests del paquete (10) y `test/astro/ssr/live-preview-admin.spec.ts` (37).
- [x] Enmienda 2026-12-17 (R4.3/R6.3): receta server-side sin flash con `ClientRouter` (`fallback="swap"`, `transition:animate="none"`) y `navigate()` en vez de `location.reload()`; `Layout.astro` monta el router solo en draft mode y `[slug].astro` refresca con `navigate` + cola de un solo vuelo. Evidencia: `templates/basic/src/pages/website/[slug].astro`, `templates/basic/src/layouts/Layout.astro`, `docs-flexicms/live-preview/server-side.md`, tests en `test/astro/ssr/live-preview-admin.spec.ts`.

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
