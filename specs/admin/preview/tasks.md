# Tasks Preview — Enlace dinámico de vista previa hacia el frontend

Checklist de ejecución. Ver `plan.md` para brechas/enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-13
- **Estado:** ✅ Fases 1–2 (R1 config/tipos, R2 resolución, R4 endpoint) completadas; Fases 3–4 pendientes.

## Fase 0 — Contrato

- [x] Registrar el contrato de Preview (R1–R7) y su estado en `specs/README.md` (área `admin`).
- [x] Documentar decisiones propias: `preview` en `AdminNavigationOptions` compartido, re-evaluación con cambios sin guardar vía endpoint interno `POST /api/admin/preview` (paridad total con Payload, decisión confirmada), `token` = JWT de la sesión, patrón de draft mode del consumidor solo en docs de usuario, Live Preview fuera de alcance.
- [x] Dejar señalada la distinción canónica con Live Preview (`docs/live-preview/` ya copiada como referencia; spec futura).

## Fase 1 — Config y tipos (R1)

- [x] `AdminNavigationOptions.preview?: PreviewFunction` + `PreviewFunction`/`PreviewOptions` en `packages/core/src/flexi/types.ts` (heredado por `CollectionAdmin`, disponible en `Global.admin`).
- [x] Validación en `flexi/config-helpers.ts`: `admin.preview` no-función → error con slug (el punto donde FlexiCMS valida la config; `defineConfig` solo compone plugins).
- [x] Unit spec de tipado/validación (`test/core/unit/admin-preview.unit.spec.ts`, 3 tests).

## Fase 2 — Resolución y endpoint interno (R2, R4)

- [x] Helper `resolvePreviewUrl` en core: async, condicional `null`, try/catch con warning del logger, URL relativa sin resolver (la resuelve quien renderiza contra su origin).
- [x] `POST /api/admin/preview` (`packages/astro/src/pages/api/admin/preview.ts` o equivalente): auth obligatoria, body `{ collection?|global?, id?, doc, locale? }`, `404`/`400` según shape, respuesta `{ url }`.
- [x] Registro con `injectRoute` en `packages/astro/src/injector/api.ts` (sin inyección no se monta en la app del consumidor).
- [x] Tests: unit del helper + HTTP del endpoint (auth, shapes, `null`, error de la función).

## Fase 3 — Admin (R3, R5)

- [ ] URL inicial resuelta en servidor durante SSR de la vista de edición y pasada a la isla (SSR-first, sin flicker).
- [ ] Botón "Preview" en `DocForm.svelte` (colecciones) y `GlobalView.svelte` (globals): `target="_blank"`, oculto con `null`.
- [ ] R3.0 — Ubicación y mark-up: `a.preview-btn#preview-button` dentro de `.admin-docform-actions__right` de `DocForm.svelte`, antes de `.admin-docform-save` (o del botón `general.save` sin drafts); sin CSS de layout nuevo (contenedor flex con `gap: 0.5rem`). Espejo del `<a>` de Payload: `aria-label`/`title` desde i18n (`form.preview`), `href={resolvedUrl}`, `target="_blank"`, SVG `icon icon--externalLink` con `class="stroke"`/`stroke-linecap="square"`, sin texto visible y `rel="noopener noreferrer"`. El icono no existe en el repo: incrustar el SVG literal y añadir en `<style>` la regla local `.preview-btn .icon--externalLink .stroke { fill: none; stroke: currentColor; stroke-width: 2px }` (y `20×20` en el SVG), ya que `admin.css` no define `.icon .stroke` global. En globals, mismo SVG y regla en el área de acciones de `GlobalView.svelte`.
- [ ] Aserción SSR en `test/astro/ssr/admin-preview.spec.ts`: `#preview-button` existe dentro de `.admin-docform-actions__right` y precede al botón de guardar.
- [ ] Re-evaluación debounced con el estado del formulario sin guardar contra el endpoint, enviando el `locale` activo en colecciones localized.
- [ ] Catálogo i18n `en`/`es`/`ca`/`fr` del label del botón.

## Fase 4 — Docs de usuario, ejemplo y cierre (R6, R7)

- [ ] `docs-flexicms/admin/preview.md`: variante co-ubicada (misma app Astro; auth por sesión, `getFlexicms().find({ draft: true })`) y separada (`previewSecret` + cookie de draft mode), nomenclatura FlexiCMS.
- [ ] Ejemplo runnable en `templates/basic` (colección con `admin.preview` y página que consume drafts).
- [ ] `test/astro/ssr/admin-preview.spec.ts`: botón renderizado/oculto, re-evaluación, auth del endpoint y rutas inyectadas.
- [ ] Script `pnpm test:preview` en verde; typecheck de core/astro y build de `templates/basic`.
- [ ] Actualizado en el mismo commit: `spec.md` (DoD), `plan.md`/`tasks.md` (Estado) y tabla de `specs/README.md`.
