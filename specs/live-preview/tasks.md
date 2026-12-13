# Tasks Live Preview — Vista previa en vivo del frontend dentro del Admin

Checklist de ejecución. Ver `plan.md` para brechas/enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-13
- **Estado:** 📐 Propuesta; Fase 0 registrada, Fases 1–6 pendientes.

## Fase 0 — Contrato

- [x] Registrar el contrato de Live Preview (R1–R8) y su estado en `specs/README.md` (área nueva `live-preview`).
- [x] Documentar decisiones propias: fidelidad total confirmada (ambos modos server-side/client-side dentro del contrato; nada diferido a V2), paquete dedicado `@flexicms/live-preview` (base vanilla + hook Svelte 5 en subpath, espejo de la API de `@payloadcms/live-preview`), endpoint interno `POST /api/admin/live-preview/url` para evaluar `url` en servidor, reload/View Transitions como equivalente funcional de `router.refresh()`.
- [x] Dejar señalada la relación con la spec hermana `admin/preview/` (enlace directo vs iframe en vivo; conviven en la vista de edición, endpoints separados).

## Fase 1 — Config y tipos (R1)

- [ ] `AdminConfig.livePreview?: LivePreviewConfig` + `LivePreviewConfig`/`LivePreviewUrlFunction`/`LivePreviewBreakpoint` en `packages/core/src/flexi/types.ts`.
- [ ] Overrides `CollectionAdmin.livePreview` y admin de Global (sin `collections`/`globals`), fusionados root→entity con prevalencia del entity.
- [ ] Validación en `flexi/config-helpers.ts`: shapes, slugs existentes, breakpoints con `label`/`name` y enteros positivos, `url` string o función.
- [ ] Unit spec de tipado/validación (`test/core/unit/live-preview-config.unit.spec.ts` o equivalente), incluida la fusión root→entity.

## Fase 2 — Endpoint de resolución (R2)

- [ ] `POST /api/admin/live-preview/url` (`packages/astro/src/pages/api/admin/live-preview/url.ts` o equivalente): auth obligatoria, body `{ collection?|global?, id?, doc, locale? }`, `404`/`400` según shape, respuesta `{ url }` sin resolver origin.
- [ ] Helper de evaluación en core reutilizable (try/catch → `null` + warning del logger), separado del de `admin/preview/`.
- [ ] Registro con `injectRoute` en `packages/astro/src/injector/api.ts`.
- [ ] Tests HTTP del endpoint (auth, shapes, `null`, error de la función).

## Fase 3 — Paquete `@flexicms/live-preview` (R6, R5.2–R5.3)

- [ ] `packages/live-preview` con base vanilla espejo de `@payloadcms/live-preview`: `ready`, `isDocumentEvent`, `isLivePreviewEvent`, `subscribe`, `unsubscribe`; validación de `event.origin` contra `serverURL` en todos los helpers.
- [ ] Merge del client-side sobre `initialData` + repopulate de relationships/uploads vía REST con `depth`/`locale`.
- [ ] Subpath `@flexicms/live-preview/svelte`: hook Svelte 5 espejo de `useLivePreview` (args `serverURL`/`initialData`/`depth?`/`apiRoute?`, retorno `{ data, isLoading }`).
- [ ] Shape de mensajes documentado y estable en el paquete (cruza el borde Admin→frontend del usuario).
- [ ] Tests del paquete: handshake `ready`, origin inválido, merge, repopulate `depth`, unsubscribe.

## Fase 4 — Isla Admin (R3–R5.1, R7.1)

- [ ] Botón "Live Preview" en `DocForm.svelte`/`GlobalView.svelte` para entidades habilitadas, conviviendo con el botón "Preview" de `admin/preview/`.
- [ ] Panel iframe + toolbar: "Responsive" default, breakpoints configurados, redimensionado custom, abrir en ventana nueva (`window.open` + eventos al handle abierto).
- [ ] Emisor document-level tras draft save/autosave/publish con handshake `ready` y re-resolución de URL por evento (cambió → navega; igual → recarga).
- [ ] Emisor client-side con form state debounceado, misma política de origin.
- [ ] `postMessage` solo al origin del iframe/ventana activo (derivado de la URL resuelta).
- [ ] Catálogo i18n `en`/`es`/`ca`/`fr` del toolbar y labels.

## Fase 5 — Ejemplo y docs de usuario (R8.1)

- [ ] `templates/basic`: ejemplo runnable co-ubicado con ambos modos (página que refresca en eventos de documento y página/isla que consume el hook Svelte con `depth` coincidente).
- [ ] `docs-flexicms/live-preview/`: overview, server-side (receta reload/View Transitions + recomendación de autosave con intervalo corto) y client-side (hook Svelte), nomenclatura FlexiCMS (`getFlexicms()`, cookies de sesión).
- [ ] Notas de seguridad para el caso separado: CSP `frame-ancestors` y cookies cross-site.

## Fase 6 — Verificación y cierre (R8.2–R8.3)

- [ ] `test/astro/ssr/live-preview-admin.spec.ts`: botón, panel, toolbar, emisores, auth del endpoint y rutas inyectadas.
- [ ] Script `pnpm test:live-preview` en verde; typecheck de core/astro/live-preview y build de `templates/basic`.
- [ ] Actualizado en el mismo commit: `spec.md` (DoD), `plan.md`/`tasks.md` (Estado) y tabla de `specs/README.md`.
