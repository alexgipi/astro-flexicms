# Tasks Live Preview — Vista previa en vivo del frontend dentro del Admin

Checklist de ejecución. Ver `plan.md` para brechas/enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-17
- **Estado:** ✅ Spec completa implementada y verificada (Fases 0–6; enmiendas del 2026-12-17: R5.1 form state rAF en client-side y sin emisión en server-side, R4.3/R6.3 refresco server-side sin flash con `ClientRouter` + `navigate()`; `pnpm test:live-preview` 10 + 37 tests y typechecks en verde).

## Fase 0 — Contrato

- [x] Registrar el contrato de Live Preview (R1–R8) y su estado en `specs/README.md` (área nueva `live-preview`).
- [x] Documentar decisiones propias: fidelidad total confirmada (ambos modos server-side/client-side dentro del contrato; nada diferido a V2), paquete dedicado `@flexicms/live-preview` (base vanilla + hook Svelte 5 en subpath, espejo de la API de `@payloadcms/live-preview`), endpoint interno `POST /api/admin/live-preview/url` para evaluar `url` en servidor, reload/View Transitions como equivalente funcional de `router.refresh()`.
- [x] Dejar señalada la relación con la spec hermana `admin/preview/` (enlace directo vs iframe en vivo; conviven en la vista de edición, endpoints separados).

## Fase 0.5 — Estructura mínima del panel (pre-F1)

Base estructural acordada antes del desarrollo completo de la spec: el botón existe, conmuta el panel y reajusta el layout del formulario; sin iframe/toolbar/protocolo todavía.

- [x] Tipos base en `packages/core/src/flexi/types.ts`: `LivePreviewConfig`/`LivePreviewEntityConfig`/`LivePreviewUrlFunction`/`LivePreviewBreakpoint`, `AdminConfig.livePreview` (raíz) y `admin.livePreview?: boolean | LivePreviewEntityConfig` vía `AdminNavigationOptions` (compartido colecciones/globals).
- [x] Helper `isLivePreviewEnabled` (`flexi/config-helpers.ts`): override de entidad (salvo `false` explícito) o slug listado en `admin.livePreview.collections`/`.globals` (R1.6 mínima).
- [x] `LivePreviewToggler.svelte` (`admin/LivePreview/`): `$bindable open`, icono ojo/ojo tachado, `aria-pressed`, estilos compartidos con `.preview-btn` (`styles/admin.css`) + modificador `--active`.
- [x] `DocForm.svelte`: prop `livePreviewEnabled` (SSR `[id].astro`), `livePreviewOpen` como `$state`, toggler en la barra de acciones antes del `preview-btn` (ramas con y sin drafts), `<LivePreview open>` y clase `collection-edit--is-live-previewing` en el root.
- [x] Layout con panel abierto: `.admin-docform-fields-layout` en una columna y `.admin-docform-sidebar` con gutter/padding de `admin-docform-main-fields` (`padding-top: 0`).
- [x] i18n `form.livePreview`/`form.exitLivePreview` en `en`/`es`/`ca`/`fr` (`@flexicms/translations`).
- [x] Persistencia de la preferencia por colección: `LIVE_PREVIEW_KEY_PREFIX`/`livePreviewKey`/`isLivePreviewKey`/`sanitizeLivePreview` en `@flexicms/core/preferences`, rama en `PUT /api/admin/preferences` (cookie booleana, patrón `NAV_OPEN_KEY`), estado inicial leído en SSR desde `[id].astro` y guardado por el toggler vía `onToggle` (sin bloquear la UI).
- [x] Evidencia: `test/core/unit/live-preview-enabled.unit.spec.ts` (6/6), `test/astro/ssr/live-preview-preferences.spec.ts` (3/3), `astro/ssr/docform*.spec.ts` (3/3), typecheck core/astro y `@flexicms/translations` test, typecheck de `templates/basic`.

Completado en fases posteriores: `GlobalView` (Fase 4), validación de config (Fase 1) e iframe/toolbar funcional (Fase 4).

### Fase 0.5b — Modo popup del Live Preview (R3.6–R3.8)

Comportamiento acordado antes de la Fase 4: la ventana externa cuenta como preview abierto, pero no se renderiza el panel inline ni se aplica la clase de layout; se detecta su cierre y no se dejan ventanas huérfanas.

- [x] `LivePreview.svelte`: `onPopupOpen` con el handle de `window.open`; si el bloqueador devuelve `null`, se mantiene el fallback del enlace y el panel inline (R3.6).
- [x] `DocForm.svelte`: estado `livePreviewPopupOpen` + referencia no reactiva al handle; el toggle (`livePreviewOpen`) sigue activo en popup, mientras que `live-preview-window` se desmonta y `collection-edit--is-live-previewing` no se aplica.
- [x] Watcher en la isla dueña con `setInterval` sobre `WindowProxy.closed`: al cerrar el popup se remonta el panel inline y se re-aplica la clase (R3.7).
- [x] `beforeunload` del Admin cierra el popup al navegar o cerrar la pestaña; apagar el toggle también lo cierra. Sin restauración del popup tras recargar: la preferencia vuelve en modo inline (R3.8).
- [x] Evidencia: `packages/astro/src/components/admin/DocForm.svelte`, `packages/astro/src/components/admin/LivePreview/LivePreview.svelte`, `pnpm --filter @flexicms/astro typecheck` y `pnpm --dir templates/basic build` en verde.

## Fase 1 — Config y tipos (R1)

- [x] `AdminConfig.livePreview?: LivePreviewConfig` + `LivePreviewConfig`/`LivePreviewUrlFunction`/`LivePreviewBreakpoint` en `packages/core/src/flexi/types.ts` (tipado y fusión root→entity en Fases 0.5/1; la función `url` usa el objeto `{ data, locale?, req, collectionConfig?, globalConfig? }` de R1.4).
- [x] Overrides `CollectionAdmin.livePreview` y admin de Global (sin `collections`/`globals`), fusionados root→entity con prevalencia del entity (tipado hecho en Fase 0.5; la fusión de runtime falta).
- [x] Validación en `flexi/config-helpers.ts`: shapes, slugs existentes, breakpoints con `label`/`name` y enteros positivos, `url` string o función.
- [x] Unit spec de tipado/validación (`test/core/unit/live-preview-config.unit.spec.ts` o equivalente), incluida la fusión root→entity (parcial: `live-preview-enabled.unit.spec.ts` cubre R1.6 mínima).

## Fase 2 — Endpoint de resolución (R2)

- [x] `POST /api/admin/live-preview/url` (`packages/astro/src/pages/api/admin/live-preview/url.ts` o equivalente): auth obligatoria, body `{ collection?|global?, id?, doc, locale? }`, `404`/`400` según shape, respuesta `{ url }` sin resolver origin.
- [x] Helper de evaluación en core reutilizable (try/catch → `null` + warning del logger), separado del de `admin/preview/`.
- [x] Registro con `injectRoute` en `packages/astro/src/injector/api.ts`.
- [x] Tests HTTP del endpoint (auth, shapes, `null`, error de la función).

## Fase 3 — Paquete `@flexicms/live-preview` (R6, R5.2–R5.3)

- [x] `packages/live-preview` con base vanilla espejo de `@payloadcms/live-preview`: `ready`, `isDocumentEvent`, `isLivePreviewEvent`, `subscribe`, `unsubscribe`; validación de `event.origin` contra `serverURL` en todos los helpers.
- [x] Merge del client-side sobre `initialData` + repopulate de relationships/uploads vía REST con `depth`/`locale`.
- [x] Subpath `@flexicms/live-preview/svelte`: hook Svelte 5 espejo de `useLivePreview` (args `serverURL`/`initialData`/`depth?`/`apiRoute?`, retorno `{ data, isLoading }`).
- [x] Shape de mensajes documentado y estable en el paquete (cruza el borde Admin→frontend del usuario).
- [x] Tests del paquete: handshake `ready`, origin inválido, merge, repopulate `depth`, unsubscribe.

## Fase 4 — Isla Admin (R3–R5.1, R7.1)

- [x] Botón "Live Preview" en `DocForm.svelte`/`GlobalView.svelte` para entidades habilitadas, conviviendo con el botón "Preview" de `admin/preview/` (DocForm + toggler básico hechos en Fase 0.5; falta `GlobalView`).
- [x] Panel iframe + toolbar: "Responsive" default, breakpoints configurados, redimensionado custom, abrir en ventana nueva (`window.open` + eventos al handle abierto).
- [x] Emisor document-level tras draft save/autosave/publish con handshake `ready` y re-resolución de URL por evento (cambió → navega; igual → recarga).
- [x] Emisor client-side con form state debounceado, misma política de origin.
- [x] `postMessage` solo al origin del iframe/ventana activo (derivado de la URL resuelta).
- [x] Catálogo i18n `en`/`es`/`ca`/`fr` del toolbar y labels.

## Fase 5 — Ejemplo y docs de usuario (R8.1)

- [x] `templates/basic`: ejemplo runnable co-ubicado con ambos modos en las **rutas reales draft-aware** (corrección 2026-12-15: funnel único `/preview` compartido con `admin.preview` vía `src/utilities/generatePreviewPath.ts`; `[slug].astro` refresca en eventos de documento y `posts/[slug].astro` consume el hook Svelte con `depth` coincidente).
- [x] `docs-flexicms/live-preview/`: overview, server-side (receta reload/View Transitions + recomendación de autosave con intervalo corto) y client-side (hook Svelte), nomenclatura FlexiCMS (`getFlexicms()`, cookies de sesión).
- [x] Notas de seguridad para el caso separado: CSP `frame-ancestors` y cookies cross-site.

## Fase 6 — Verificación y cierre (R8.2–R8.3)

- [x] `test/astro/ssr/live-preview-admin.spec.ts`: botón, panel, toolbar, emisores, auth del endpoint y rutas inyectadas.
- [x] Script `pnpm test:live-preview` en verde (paquete 7/7 + suite 28/28); `pnpm test` en verde (737 passed, 41 skipped); typecheck de core/astro/translations/live-preview y `templates/basic`, build del template.
- [x] Actualizados `spec.md` (DoD), `plan.md`/`tasks.md` (Estado) y la tabla de `specs/README.md`.

## Corrección 2026-12-15 — DataCloneError del postMessage (R4/R5)

Los proxies de `$state` (Svelte 5) del form state no son serializables por el structured clone de `postMessage`: el evento explotaba en consola y **nunca llegaba al iframe** (el preview solo se actualizaba "a veces", con docs de campos primitivos top-level que sí clonaban).

- [x] `packages/astro/src/lib/live-preview-clone.ts`: `toCloneableData` — copia plana profunda que desenvuelve proxies vía sus traps, preserva `File`/`Blob`/`Date`/`RegExp`, descarta funciones y corta ciclos (`WeakMap`). Sin `snapshot` de `svelte`: ese export no existe en el entry SSR/Node y el emisor se importa durante el SSR de las islas.
- [x] `post()` de `live-preview-emitter.ts` serializa `data` con `toCloneableData` antes de `postMessage` — cubre `sendFormState`, `sendDocumentEvent`, el re-envío del handshake y `GlobalView` (emisor compartido).
- [x] Tests funcionales del helper en `test/astro/ssr/live-preview-admin.spec.ts` (5: copia profunda, proxy ajeno clonable, `File`/`Date` preservados y funciones descartadas, ciclos, cableo del emisor).
- [x] Verificación: `pnpm test:live-preview` (7 + 33), `pnpm test` (742 passed, 41 skipped), `pnpm --filter @flexicms/astro typecheck`, `pnpm --dir templates/basic typecheck/build` en verde.

## Enmienda 2026-12-15 — Sin reload forzado del iframe (R3.4)

Tras cada save/autosave el Admin re-asignaba `iframe.src` (vía `reloadToken`) **y además** la página del iframe hacía su propio `location.reload()` al recibir el evento: doble refresh y flash visible en el iframe en cada guardado.

- [x] `live-preview-emitter.ts`: fuera el callback `reload` y `reloadWhenUnchanged` — `reResolve` solo hace `setURL` (el iframe navega con el binding del `src` solo si la URL cambió). El refresh del contenido es responsabilidad del frontend (receta R6.3), igual que `RefreshRouteOnSave` en Payload.
- [x] `DocForm.svelte`, `GlobalView.svelte` y `LivePreview.svelte`: retirados `livePreviewReloadToken`, el prop `reloadToken` y el efecto `iframe.src = frameUrl` (cableo muerto).
- [x] `docs-flexicms/live-preview/server-side.md`: el párrafo de re-resolución reescrito ("si no cambia, el Admin no hace nada").
- [x] Test: "el Admin no fuerza reload del iframe" en `test/astro/ssr/live-preview-admin.spec.ts`.
- [x] Verificación: `pnpm test:live-preview` (7 + 34), `pnpm --filter @flexicms/astro typecheck` en verde.

## Enmienda 2026-12-15 — form state vivo, handshake robusto y cache aislada (R4/R5/R6)

El preview client-side no reflejaba las ediciones: `sendFormState()` enviaba `current` (doc guardado) en lugar del estado del form. Además un `ready()` único se perdía si la isla del Admin hidraba después de cargar el iframe (emisor mudo e `isLoading` colgado), y el cache de merges era global al módulo (filtraba datos entre documentos).

- [x] `live-preview-emitter.ts`: `getFormState` separado de `getDocument` — `sendFormState()` envía el form state vivo (`toBody()` en DocForm); `sendDocumentEvent()` conserva el doc persistido. `GlobalView` usa su `doc` reactivo para ambos.
- [x] `packages/live-preview/src/ready.ts`: reenvía `ready` hasta recibir ACK del Admin (o 20 intentos), con cleanup del listener/temporizador.
- [x] `packages/live-preview/src/{handleMessage,subscribe}.ts`: `createMergeCache()` por suscripción, `resetCache()` queda como no-op de compatibilidad; el merge sucesivo ya no cruza entre vistas.
- [x] `packages/live-preview/src/svelte/useLivePreview.svelte.ts`: `isLoading` arranca en `false` (SSR ya entregó `initialData`); constraints relajados a `object` y `LivePreviewPost.svelte` genérico — resuelve el error TS `Posts` ↔ `Record<string, unknown>` en `posts/[slug].astro`.
- [x] Core (`local-api/operations.ts`): en lecturas `draft: true` el `where` se evalúa sobre el snapshot de versión, así un slug cambiado en borrador resuelve en `/<slug>?draft=true` (`test/core/integration/draft-slug-query.int.spec.ts`). El badge de `[slug].astro` muestra `Preview` cuando el doc ya está publicado, en vez de `Draft preview`.
- [x] Tests: handshake con reintento y cache aislado (`packages/live-preview/tests/live-preview.test.ts`), emisor form-state vs guardado (`test/astro/ssr/live-preview-admin.spec.ts`), draft slug (`test/core/integration/draft-slug-query.int.spec.ts`).
- [x] Verificación en navegador: posts reflejan ediciones sin reload y sin `Loading…`; pages con slug cambiado en draft muestran el contenido (no 404) y el badge pasa a `Preview` tras publicar.
- [x] Verificación: `pnpm test:live-preview` (8 + 36), `pnpm test` (746 passed, 41 skipped), typecheck de live-preview/astro/template en verde.

## Enmienda 2026-12-17 — Form state en tiempo real (R5.1)

El live preview client-side se percibía lento porque el form state se emitía con el debounce del autosave (800 ms, trailing) y cada envío además llamaba a `reResolve()` (`POST /api/admin/live-preview/url`), también en server mode donde el form state se ignoraba. En server-side el refresco no puede adelantarse al guardado (la página se renderiza en servidor), así que el debounce del autosave es necesario y el form state no debe emitirse.

- [x] `packages/live-preview/src/ready.ts`: `ready({ serverURL, mode = 'server' })` declara `mode` en el handshake; `useLivePreview` pasa `mode: 'client'`.
- [x] `packages/astro/src/lib/live-preview-emitter.ts`: el emisor recuerda el modo del `ready`; `sendFormState()` solo emite en client-side y ya no llama a `reResolve()`; en server-side el handshake recibe un ACK mínimo (`ack: true`, sin datos) y `sendFormState()` es no-op. `sendDocumentEvent()` conserva `reResolve()` tras guardar.
- [x] `DocForm.svelte`/`GlobalView.svelte`: el efecto de form state sustituye el `setTimeout(interval)` por `requestAnimationFrame` coalescido (un envío por frame).
- [x] `packages/live-preview/src/{mergeData,handleMessage,subscribe}.ts`: cache de relaciones por `endpoint|depth|locale` por suscripción (no re-fetch por tecla) y descarte de merges obsoletos por secuencia.
- [x] Docs `client-side.md`/`server-side.md` actualizadas (modo en `ready`, emisión inmediata, slug se re-resuelve al guardar).
- [x] Tests: paquete 10/10 (modo en `ready`, cache de relaciones, orden por secuencia) y suite 37/37 (form state client sin fetch, server sin form state + ACK) en `pnpm test:live-preview`; `pnpm --filter @flexicms/astro typecheck` en verde.

## Enmienda 2026-12-17 — Server-side sin flash (R4.3/R6.3)

`window.location.reload()` en el evento de documento produce una navegación completa del iframe con pantalla en blanco entre documentos. La receta recomendada sustituye el reload por navegación client-side de Astro (`ClientRouter` + `navigate()`): el HTML se sigue renderizando en servidor con el documento guardado, pero el DOM se sustituye sin recargar el documento, conservando estilos y el handshake con el Admin.

- [x] `templates/basic/src/layouts/Layout.astro`: prop `clientRouter` que monta `<ClientRouter fallback="swap" />` solo cuando se pide (draft mode), y `<html transition:animate="none">` para swap sin animación.
- [x] `templates/basic/src/pages/website/[slug].astro`: `clientRouter={draftMode}`; el listener de `isDocumentEvent` llama a `refresh()` con `navigate(pathname + search, { history: 'replace' })`, cola de un solo vuelo (`refreshing`/`pending`) y listener en `window` (persiste entre swaps).
- [x] `docs-flexicms/live-preview/server-side.md`: receta actualizada con `ClientRouter`/`navigate()`, explicación del flash de `location.reload()`, nota de `@view-transition` nativo como alternativa y fallback documentado.
- [x] Tests de cableo en `test/astro/ssr/live-preview-admin.spec.ts` (template usa `navigate(`/`ClientRouter`, Layout expone `clientRouter`, docs mencionan `ClientRouter`).
- [x] Verificación: `pnpm test:live-preview`, typecheck y build de `templates/basic`.
