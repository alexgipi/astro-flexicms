# Plan Preview — Enlace dinámico de vista previa hacia el frontend

Brechas frente al contrato de `spec.md` y enfoque de implementación. `specs/README.md` es la fuente de progreso.

- **Última actualización:** 2026-12-13
- **Estado:** 📐 Propuesta; pendiente de implementación (paridad total con Payload confirmada: re-evaluación con cambios sin guardar vía endpoint interno).

## Estado actual

- `grep preview` sobre `packages/core/src/flexi/types.ts` no devuelve coincidencias: ni `AdminNavigationOptions` (`types.ts:784`) ni `CollectionAdmin` (`types.ts:771`) ni `Global.admin` (`types.ts:985`) declaran `preview`. El admin de Global hoy solo es `AdminNavigationOptions` (`group`/`hidden`/`description`).
- `DocForm.svelte`/`GlobalView.svelte` no renderizan ningún botón de preview; no existe endpoint de resolución ni entrada en `injector/api.ts` para ello.
- Piezas que la spec consume y ya están implementadas: lecturas `draft: true` (versions V4.6; ya usadas por `CollectionView.svelte:329`), JWT de sesión con cookie `flexicms-token` (`packages/core/src/auth/cookies.ts:3`, `signToken` en `auth/operations.ts`), `locale` de edición en la isla (`DocForm` localeContext), middleware auth de `/api/admin/*` y patrón de endpoint interno + `injectRoute` de locked-documents (`packages/astro/src/injector/api.ts`).
- Documentación de referencia copiada: `docs/admin/preview.mdx` y `docs/live-preview/` (2026-12-13); esta spec cubre solo la primera.
- Evidencia de estado: rutas anteriores; no hay implementación de preview todavía.

## Brechas frente al contrato

| # | Brecha | Requisitos | Estado |
| --- | --- | --- | --- |
| G1 | `preview` tipado en `AdminNavigationOptions` (Collection + Global) y validado | R1 | Pendiente. |
| G2 | Helper de resolución (absoluta/relativa, async, condicional `null`, errores no rompen la vista) | R2 | Pendiente. |
| G3 | Botón "Preview" en `DocForm`/`GlobalView` con URL inicial SSR y re-evaluación debounced con estado sin guardar | R3 | Pendiente. |
| G4 | Endpoint interno `POST /api/admin/preview` con auth + inyección en `injector/api.ts` | R4 | Pendiente. |
| G5 | Catálogos i18n `en`/`es`/`ca`/`fr` | R5 | Pendiente. |
| G6 | `docs-flexicms/admin/preview.md` (variantes co-ubicada/separada) + ejemplo en `templates/basic` | R6 | Pendiente. |
| G7 | Cobertura ejecutable (`pnpm test:preview`, SSR spec) | R7 | Pendiente. |

## Enfoque y límites

- **Ubicación del tipo:** `preview` entra en `AdminNavigationOptions` (compartido), así `CollectionAdmin` lo hereda y `Global.admin` lo gana sin crear un `GlobalAdmin` nuevo. La firma vive junto al tipo con JSDoc que cita la referencia.
- **Resolución en servidor (G2):** helper puro en core (`resolvePreviewUrl`) que recibe `{ config, collection|global, doc, locale, req, token }`, ejecuta la función con try/catch (throw/reject → `null` + warning por el logger) y devuelve `{ url }` sin resolver la parte de origin — la URL relativa se resuelve contra el origin de la petición solo al renderizar el `href`, tanto en SSR como en la respuesta del endpoint (quien renderiza conoce su origin; el core no lo asume).
- **Endpoint (G3/G4):** `POST /api/admin/preview` bajo el middleware auth existente de `/api/admin/*`; body `{ collection?|global?, id?, doc, locale? }`; usa el helper de core; `404`/`400` según shape; registrado con `injectRoute`. Es la única vía de re-evaluación: la función de config nunca viaja al cliente.
- **Isla (G3):** la página de edición resuelve la URL inicial en servidor (SSR-first, sin flicker) y la pasa como prop; `DocForm`/`GlobalView` re-evalúan debounced (mismo ritmo que otros efectos de formulario) con `toBody()`-like del estado actual, enviando el `locale` activo. `null` → botón oculto. El enlace lleva `target="_blank"` (Preview navega fuera del Admin; Live Preview es otra spec).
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
