# Plan Preview — Enlace dinámico de vista previa hacia el frontend

Brechas frente al contrato de `spec.md` y enfoque de implementación. `specs/README.md` es la fuente de progreso.

- **Última actualización:** 2026-12-15
- **Estado:** ✅ Implementado y verificado (Fases 0–4; R1–R7; corrección del ejemplo 2026-12-15: funnel único compartido con Live Preview).

## Estado actual

- F1 cerrada: `AdminNavigationOptions.preview`, `PreviewFunction` y `PreviewOptions` viven en `packages/core/src/flexi/types.ts` y se re-exportan desde `flexi/index.ts`; `validateAdminNavigation` (`flexi/config-helpers.ts`) valida que sea función con mensaje con el slug; `test/core/unit/admin-preview.unit.spec.ts` (3 tests) y typecheck de core en verde. `CollectionAdmin` lo hereda y `Global.admin` lo gana sin nuevo tipo.
- `DocForm.svelte`/`GlobalView.svelte` no renderizan ningún botón de preview; no existe endpoint de resolución ni entrada en `injector/api.ts` para ello.
- Piezas que la spec consume y ya están implementadas: lecturas `draft: true` (versions V4.6; ya usadas por `CollectionView.svelte:329`), JWT de sesión con cookie `flexicms-token` (`packages/core/src/auth/cookies.ts:3`, `signToken` en `auth/operations.ts`), `locale` de edición en la isla (`DocForm` localeContext), middleware auth de `/api/admin/*` y patrón de endpoint interno + `injectRoute` de locked-documents (`packages/astro/src/injector/api.ts`).
- Documentación de referencia copiada: `docs/admin/preview.mdx` y `docs/live-preview/` (2026-12-13); esta spec cubre solo la primera.
- F4 cerrada: `docs-flexicms/admin/preview.md` (config, opciones, SSR + endpoint, variantes co-ubicada y separada) enlazada desde `docs-flexicms/README.md`; ejemplo runnable en `templates/basic` (`pages.admin.preview`, pane `website/preview/[id].astro` con `draft: true`, middleware con `isPreviewRoute` para resolver la sesión); script `pnpm test:preview`. Evidencia: `pnpm test:preview` 22/22, `pnpm test` 699/699 (41 skipped), `pnpm --filter @flexicms/core typecheck`, `pnpm --filter @flexicms/astro typecheck`, `pnpm --dir templates/basic typecheck`, `pnpm --dir templates/basic build`, `pnpm --filter @flexicms/translations test` 10/10.
- **Corrección 2026-12-15:** el ejemplo pasó a un **funnel único compartido con Live Preview** (patrón `/next/preview` de Payload): `generatePreviewPath` (`src/utilities/`) apunta `admin.preview` y `admin.livePreview.url` al mismo `/preview`, que valida la sesión y redirige a la ruta real con `?draft=true` (`preview.astro`); el borrador lo resuelve la página real draft-aware (`[slug].astro`, `posts/[slug].astro`), no una ruta dedicada — el par anterior (`preview/[id].astro` + `/preview/pages/<slug>`) 404-eaba (dos segmentos sin matching). Evidencia: `pnpm test:preview` 22/22, `pnpm test:live-preview` 7 + 28, typecheck y build del template en verde.

## Brechas frente al contrato

| # | Brecha | Requisitos | Estado |
| --- | --- | --- | --- |
| G1 | `preview` tipado en `AdminNavigationOptions` (Collection + Global) y validado | R1 | ✅ F1: tipos + `validateAdminNavigation` + unit spec. |
| G2 | Helper de resolución (absoluta/relativa, async, condicional `null`, errores no rompen la vista) | R2 | ✅ F2: `flexi/preview.ts` + unit spec. |
| G3 | Botón "Preview" en `DocForm`/`GlobalView` con URL inicial SSR y re-evaluación debounced con estado sin guardar | R3 | ✅ F3: SSR + mark-up canónico + debounce + `locale`. |
| G4 | Endpoint interno `POST /api/admin/preview` con auth + inyección en `injector/api.ts` | R4 | ✅ F2: handler + `injectRoute` + SSR spec. |
| G5 | Catálogos i18n `en`/`es`/`ca`/`fr` | R5 | ✅ F3: `form.preview` en los cuatro catálogos. |
| G6 | `docs-flexicms/admin/preview.md` (variantes co-ubicada/separada) + ejemplo en `templates/basic` | R6 | ✅ F4: doc + índice + ejemplo runnable. |
| G7 | Cobertura ejecutable (`pnpm test:preview`, SSR spec) | R7 | ✅ F4: 22/22, suite 699/699, typechecks y build del template. |

## Enfoque y límites

- **Ubicación del tipo:** `preview` entra en `AdminNavigationOptions` (compartido), así `CollectionAdmin` lo hereda y `Global.admin` lo gana sin crear un `GlobalAdmin` nuevo. La firma vive junto al tipo con JSDoc que cita la referencia.
- **Resolución en servidor (G2):** helper puro en core (`resolvePreviewUrl`) que recibe `{ config, collection|global, doc, locale, req, token }`, ejecuta la función con try/catch (throw/reject → `null` + warning por el logger) y devuelve `{ url }` sin resolver la parte de origin — la URL relativa se resuelve contra el origin de la petición solo al renderizar el `href`, tanto en SSR como en la respuesta del endpoint (quien renderiza conoce su origin; el core no lo asume).
- **Endpoint (G3/G4):** `POST /api/admin/preview` bajo el middleware auth existente de `/api/admin/*`; body `{ collection?|global?, id?, doc, locale? }`; usa el helper de core; `404`/`400` según shape; registrado con `injectRoute`. Es la única vía de re-evaluación: la función de config nunca viaja al cliente.
- **Isla (G3):** la página de edición resuelve la URL inicial en servidor (SSR-first, sin flicker) y la pasa como prop; `DocForm`/`GlobalView` re-evalúan debounced (mismo ritmo que otros efectos de formulario) con `toBody()`-like del estado actual, enviando el `locale` activo. `null` → botón oculto. El enlace lleva `target="_blank"` (Preview navega fuera del Admin; Live Preview es otra spec).
- **Ubicación/mark-up del botón (G3, R3.0):** se reutiliza el contenedor existente `.admin-docform-actions__right` de `DocForm.svelte`, situando `a.preview-btn#preview-button` a la derecha de la barra y antes del botón de guardar (`.admin-docform-save`, o el `general.save` en la rama sin drafts). El contenedor ya es flex con `gap: 0.5rem`, así que no se añade CSS de layout. El mark-up replica el de Payload (`<a>` con `aria-label`/`title` i18n, `href`, `target="_blank"` y el SVG `icon icon--externalLink`, sin texto visible), más `rel="noopener noreferrer"` como endureimiento local. El icono **no existe en el repo** (sin componente ni estilo `icon--externalLink`; no hay `.icon .stroke` global en `admin.css`), así que el SVG se incrusta literalmente y se estiliza con una regla local `.preview-btn .icon--externalLink .stroke` (`fill: none; stroke: currentColor; stroke-width: 2px`), igual que otros SVG del Admin se estilizan por componente. `GlobalView.svelte` delega en `DocForm` con `entity="global"` y hereda el mismo contrato sin duplicar markup.
- **`token`:** el JWT de la sesión actual se obtiene en servidor (cookie `flexicms-token`); `null` sin sesión. No se genera nada específico de preview.
- **Docs de usuario (G6):** `docs-flexicms/admin/preview.md` muestra primero la variante co-ubicada (canónica en FlexiCMS: la app vive en el mismo proyecto Astro, p. ej. `templates/basic`; auth por la sesión existente, `getFlexicms().find({ draft: true })`), y después la separada (`previewSecret` + cookie de draft mode + redirect), equivalente Astro del bloque Next.js de la referencia. Ninguna de las dos es runtime del core.
- Live Preview (`docs/live-preview/`) no se aborda aquí: spec propia cuando toque.
- GraphQL fuera de alcance (FlexiCMS no expone GraphQL).

## Fases propuestas

1. **Tipos y validación (R1):** `AdminNavigationOptions.preview` + `PreviewOptions`/`PreviewFunction` en `flexi/types.ts`; validación en `flexi/config-helpers.ts`; unit spec.
2. **Resolución y endpoint (R2, R4):** `resolvePreviewUrl` en core + `POST /api/admin/preview` inyectado en `injector/api.ts`; tests unit del helper y HTTP del endpoint.
3. **Admin (R3, R5):** URL inicial SSR en las vistas de edición, botón en `DocForm`/`GlobalView` con re-evaluación debounced y `locale`, i18n en cuatro idiomas.
4. **Docs, ejemplo y cierre (R6, R7):** `docs-flexicms/admin/preview.md`, ejemplo runnable en `templates/basic`, `test/astro/ssr/admin-preview.spec.ts`, script `pnpm test:preview` y actualización de `spec.md`/`plan.md`/`tasks.md`/`specs/README.md` en el mismo commit.

## Decisiones abiertas para implementación

- Cadencia del debounce de re-evaluación: alinear con la que ya usan otros efectos de `DocForm` (slug/autosave) en vez de introducir un valor nuevo.
- Si el botón debe deshabilitarse (en vez de ocultarse) mientras una re-evaluación async está en vuelo: recomendado mantener visible la última URL válida y actualizar al llegar la respuesta (sin flicker del botón).
