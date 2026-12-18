# Plan Live Preview — Vista previa en vivo del frontend dentro del Admin

Brechas frente al contrato de `spec.md` y enfoque de implementación. `specs/README.md` es la fuente de progreso.

- **Última actualización:** 2026-12-17
- **Estado:** ✅ Spec completa implementada y verificada (Fases 0–6; correcciones R3.4/R4/R5/R6 del 2026-12-15; enmiendas del 2026-12-17: R5.1 form state rAF en client y silenciado en server, R4.3/R6.3 server-side sin flash con `ClientRouter` + `navigate()`; `pnpm test:live-preview` 10 + 37 tests, typechecks en verde; `pnpm test` con 803 passed y 1 fallo ajeno en `upload-field-local-api.int.spec.ts`).

## Estado actual

- `AdminConfig` (`packages/core/src/flexi/types.ts:1081`) solo declara `user`/`i18n`/`components`: no existe `livePreview` en raíz ni en `CollectionAdmin`/admin de Global. Tampoco existe `packages/live-preview`.
- `DocForm.svelte`/`GlobalView.svelte` no tienen panel iframe, toolbar ni emisor de `postMessage`; no hay ningún iframe en el Admin.
- Piezas que la spec consume y ya están implementadas:
  - Eventos de guardado en la isla: `save(action)` con `"draft" | "publish" | "autosave"` en `DocForm.svelte` — el punto natural para emitir eventos document-level (R4).
  - Form state vivo: `draft` como `$state` en la isla (misma fuente que usa el botón de Preview para re-evaluarse) — base del modo client-side (R5).
  - REST `/api/{col}/{id}` con `depth` y `locale` (specs `queries/`, `rest-api/`) — para el repopulate del client-side.
  - Lecturas `draft: true` (versions V4.6) y autosave (`versions/`).
  - Auth por cookie `flexicms-token` + middleware de `/api/admin/*` + patrón `injectRoute` (`injector/api.ts`) de locked-documents — para el endpoint de resolución (R2).
  - Patrón de popup Svelte con floating-ui (`SettingsMenu.svelte`) — referencia de UI para el toolbar (R3).
  - Catálogos i18n `en`/`es`/`ca`/`fr` (`@flexicms/translations`).
  - `templates/basic` co-ubicado — destino del ejemplo con ambos modos.
- Referencia copiada: `docs/live-preview/` (overview/frontend/server/client, 2026-12-13). Spec hermana registrada: `specs/admin/preview/` (mismo patrón de endpoint interno, semánticas separadas).
- Evidencia de estado: `DocForm.svelte`/`GlobalView.svelte`, `LivePreview*.svelte`, `lib/live-preview-{client,server,emitter}.ts`, endpoint `/api/admin/live-preview/url`, `packages/core/src/flexi/live-preview.ts`, `packages/live-preview/`, docs y ejemplo en `templates/basic`. Verificación: `pnpm test:live-preview` (7 + 28), `pnpm test`, typechecks y build del template.

## Brechas frente al contrato

| # | Brecha | Requisitos | Estado |
| --- | --- | --- | --- |
| G1 | `livePreview` tipado (raíz + overrides merge root→entity) + breakpoints + validación | R1 | ✅ `resolveLivePreviewConfig` + `validateLivePreview` en `flexi/config-helpers.ts`; unit spec de config. |
| G2 | Endpoint interno `POST /api/admin/live-preview/url` + inyección | R2 | ✅ endpoint + `resolveLivePreviewUrl` (core) + `injectRoute` + tests HTTP/SSR. |
| G3 | Panel en la isla: botón, iframe, toolbar (Responsive/breakpoints/zoom/ventana nueva) + i18n | R3 | ✅ `LivePreview.svelte`/`LivePreviewPopup.svelte` con floating-ui, URL real compartida, breakpoints/Custom y zoom; `DocForm` + `GlobalView`; popup sin huérfanos. |
| G4 | Emisor document-level (save/autosave/publish) con handshake `ready` | R4 | ✅ `createLivePreviewEmitter` + `ready`/`isDocumentEvent` del paquete. |
| G5 | Emisor client-side (form state inmediato; server solo eventos de documento) | R5.1 | ✅ handshake con `mode`; client: rAF por cambio sin `reResolve`; server: ACK sin form state; receptor con cache de relaciones y orden por secuencia. |
| G6 | Paquete `@flexicms/live-preview`: base vanilla + merge/repopulate + hook Svelte + validación de origin | R5.2–R5.3, R6 | ✅ `packages/live-preview` con subpath `/svelte` y 7 tests. |
| G7 | Seguridad bidireccional (origin en emisor y helper) + docs CSP/cookies | R7 | ✅ `event.origin` validado en ambos extremos; docs `live-preview/`. |
| G8 | Docs de usuario + ejemplo `templates/basic` + cobertura ejecutable | R8 | ✅ docs de los dos modos, ejemplo con `pages`/`posts` (server sin flash con `ClientRouter` + `navigate()`), `pnpm test:live-preview` en verde. |

## Enfoque y límites

- **Fidelidad:** mismas opciones/merge/toolbar/API del paquete que Payload (`url`/`collections`/`globals`/`breakpoints`, "Responsive" default, `ready`/`isDocumentEvent`/`isLivePreviewEvent`/`subscribe`/`unsubscribe`, hook con `serverURL`/`initialData`/`depth`/`apiRoute` → `{ data, isLoading }`). El bloque Next.js/React de la referencia se traduce: `router.refresh()` → reload/View Transitions documentado como receta; hooks React/Vue → base vanilla + hook Svelte 5 en subpath (Svelte es el ecosistema canónico de FlexiCMS).
- **Endpoint (G2):** espejo del de `admin/preview/` con semántica propia (`POST /api/admin/live-preview/url`): evalúa `url` en servidor con el `doc`/`locale` del body, devuelve `{ url }` sin resolver el origin (lo resuelve quien monta el iframe). La isla re-resuelve en cada evento: URL cambiada → navega; igual → recarga.
- **Isla (G3/G4/G5):** el panel, el toolbar y los emisores viven dentro de `DocForm`/`GlobalView` (donde ya están el form state `$state` y los `save(action)`); no se crea una isla raíz nueva. El handshake `ready` gatea ambos emisores; el `postMessage` se dirige siempre al origin del iframe/ventana activo. Ventana nueva = `window.open` del mismo URL + eventos al handle abierto (parity con el breakout de Payload).
- **Popup (G3, R3.6–R3.8):** el handle de `window.open` y el watcher de `WindowProxy.closed` viven en `DocForm`, no en el panel: al abrir el popup el panel se desmonta, así que un polling dentro de `LivePreview.svelte` moriría con él. Mientras el popup está abierto el toggle sigue activo pero no hay clase de layout ni `live-preview-window`; al detectar `closed` se remonta el panel inline. `beforeunload` cierra el popup (mejora sobre Payload, que lo deja huérfano al navegar) y apagar el toggle lo cierra también. Sin restauración del popup tras recargar: la preferencia vuelve en modo inline.
- **Paquete (G6):** `packages/live-preview` (naming en línea con `email-nodemailer`/`storage-s3`). Base framework-agnostic con la API espejo de `@payloadcms/live-preview` (vanilla, sin dependencias del Admin) + subpath `svelte` con el hook `useLivePreview`-equivalente sobre runes (`$state`/`$derived`). El merge del client-side repopula vía REST con el `depth` de la petición inicial (misma mecánica y troubleshooting que la referencia).
- **Seguridad (G7):** origin del emisor derivado de la URL resuelta (config de confianza); helpers validan `event.origin` contra `serverURL`. Caso separado documentado (CSP `frame-ancestors`, cookies cross-site) sin runtime nuevo — el caso canónico de FlexiCMS es co-ubicado (mismo origen, `templates/basic`).
- **Server-side guidance (parity):** recomendar autosave con intervalo corto en la docs de usuario, igual que la referencia recomienda bajar `versions.autoSave.interval`.
- GraphQL fuera de alcance (FlexiCMS no expone GraphQL).

## Fases propuestas

1. **Config y tipos (R1):** `AdminConfig.livePreview` + overrides en `CollectionAdmin`/Global + `LivePreviewConfig`/`LivePreviewUrlFunction`/`LivePreviewBreakpoint` en `flexi/types.ts`; validación en `flexi/config-helpers.ts`; unit spec.
2. **Endpoint de resolución (R2):** `POST /api/admin/live-preview/url` + `injectRoute` en `injector/api.ts`; tests HTTP (auth, shapes, `null`, error de la función).
3. **Paquete base y hook Svelte (R6, R5.2–R5.3):** `packages/live-preview` con base vanilla + subpath Svelte; merge/repopulate con `depth`; tests del paquete (handshake, origin, merge, unsubscribe).
4. **Isla Admin (R3–R5.1, R7.1):** botón, panel iframe, toolbar con breakpoints y ventana nueva, emisores document-level y form-state debounceado con handshake `ready`; i18n en cuatro idiomas.
5. **Ejemplo y docs de usuario (R8.1):** `templates/basic` con ambos modos; `docs-flexicms/live-preview/` (overview/server/client, nomenclatura FlexiCMS). Corrección 2026-12-15: funnel único `/preview` compartido con `admin.preview` (patrón `/next/preview` de Payload); los modos viven en las rutas reales draft-aware, no en rutas dedicadas. Corrección 2026-12-15 (bis): `DataCloneError` del `postMessage` con proxies de `$state` — `toCloneableData` (`packages/astro/src/lib/live-preview-clone.ts`) serializa el form state en `post()` del emisor. Enmienda R3.4 (2026-12-15): sin reload forzado del iframe tras eventos de documento (el refresh vive en el frontend, parity `RefreshRouteOnSave`); el reload forzado provocaba doble refresh y flash en cada save/autosave. Enmienda R4/R5/R6 (2026-12-15): `getFormState` separado del doc guardado, `ready()` con reintentos hasta ACK, cache de merges por suscripción, `isLoading` sin falso loading en el mount y props genéricas para tipos generados de colección. Enmienda R5.1 (2026-12-17): `ready({ mode })`; client-side emite form state por cambio coalescido con `requestAnimationFrame` sin debounce ni `reResolve`; server-side solo ACK (sin form state) porque el refresco cuelga del autosave; `mergeData` cachea relaciones y `subscribe` descarta merges obsoletos. Enmienda R4.3/R6.3 (2026-12-17): receta server-side sin flash con `ClientRouter` (`fallback="swap"`, `transition:animate="none"`) y `navigate()` con `history: replace` en vez de `location.reload()`.
6. **Verificación y cierre (R8.2–R8.3):** `test/astro/ssr/live-preview-admin.spec.ts`, script `pnpm test:live-preview`, typecheck core/astro/live-preview, build del template; `spec.md`/`plan.md`/`tasks.md`/`specs/README.md` en el mismo commit.

## Decisiones abiertas para implementación

- [x] Cadencia del debounce del form state client-side: resuelto 2026-12-17 — sin debounce en client-side (rAF por cambio, R5.1); el debounce del autosave se conserva solo para save/server-side.
- Shape exacto de los payloads de mensaje (`type`, nombres de campos): mantenerlos estables y versionados desde el día uno porque cruzan el borde Admin→frontend del usuario (no se pueden refactorizar sin romper consumidores); documentarlos en el paquete.
- Si el panel se renderiza siempre en el DOM (oculto) o se monta al abrir: preferir montar al abrir para no cargar iframes ocultos en cada edición.
- Coordinación con `admin/preview/` en `AdminNavigationOptions`: ambas specs añaden claves distintas (`preview` vs `livePreview`) a configs hermanas; implementar sin acoplar semánticas (endpoints separados).
