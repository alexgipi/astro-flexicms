# Spec Preview — Enlace dinámico de vista previa hacia el frontend

- **Referencia:** `docs/admin/preview.mdx` (Payload; el bloque Next.js de la referencia es patrón del consumidor, no contrato del CMS).
- **Ámbito:** `admin.preview` en Collection y Global Config, resolución de URL (absoluta/relativa, async, condicional), botón "Preview" en la vista de edición con re-evaluación ante cambios sin guardar, endpoint interno de resolución y `token` de la sesión. Live Preview tiene spec propia: [`../../live-preview/`](../../live-preview/).
- **Última actualización:** 2026-12-15
- **Estado:** ✅ Implementado y verificado (Fases 0–4; R1–R7; corrección del ejemplo 2026-12-15: funnel único compartido con Live Preview).
- **Relacionado:** [`../../live-preview/`](../../live-preview/) (spec hermana: iframe en vivo vs enlace directo; conviven en la vista de edición con endpoints separados), [`../../versions/`](../../versions/) (`draft: true`, V4.6), [`../../authentication/`](../../authentication/) (JWT/cookie `flexicms-token`), [`../../configuration/localization/`](../../configuration/localization/) (`locale`), [`../locked-documents/`](../locked-documents/) (patrón de endpoint interno `/api/admin/*`).

## Contexto y decisiones

Preview genera un enlace directo al frontend para el documento que se edita: un botón "Preview" en la vista de edición con `href` resuelto por una función de configuración. No renderiza el frontend dentro del Admin (eso es Live Preview, spec futura) y no añade mecanismos de datos nuevos: el consumidor consulta con `draft: true` (ya implementado, versions V4.6) y se autentica con la sesión existente. FlexiCMS sigue el comportamiento de Payload con estas decisiones propias:

1. **`preview` vive en `AdminNavigationOptions`** (`packages/core/src/flexi/types.ts`), compartido por `CollectionAdmin` y el admin de Global, de modo que ambas configs la aceptan con el mismo contrato (parity: Payload la declara en Collection y Global Config).
2. **La función se evalúa en servidor**, nunca se serializa al cliente (no es serializable, como el resto de la config). La vista de edición resuelve la URL inicial durante SSR con el doc guardado (SSR-first) y la isla Svelte la **re-evalúa debounced con el estado del formulario sin guardar** vía endpoint interno `POST /api/admin/preview` — parity con Payload, cuya referencia exige que `doc` "includes changes that have not yet been saved" (decisión confirmada: parity total, no solo URL al cargar).
3. **URL relativa** se resuelve contra el origin de la petición; la absoluta se usa tal cual. `null`/`undefined` oculta el botón (renderizado condicional, parity).
4. **`options.token`** es el JWT de la sesión actual (`flexicms-token`); `null` si no hay sesión. En la app co-ubicada (mismo proyecto Astro, p. ej. `templates/basic`) la cookie ya viaja sola y el frontend puede autenticar con la sesión sin ningún secreto; el patrón `previewSecret` + cookie de draft mode de la referencia es la variante para frontends desplegados por separado y **es responsabilidad del consumidor** — se documenta como ejemplo Astro en `docs-flexicms/`, no es runtime de FlexiCMS.
5. El botón abre el enlace fuera del Admin (`target="_blank"`); el contenido al que se llega queda protegido por el access que el consumidor decida aplicar.
6. GraphQL no existe en FlexiCMS; nada de la referencia aplica al respecto.
7. **Funnel único compartido con Live Preview (corrección 2026-12-15):** el ejemplo de `templates/basic` replica el patrón `/next/preview` de Payload — `admin.preview` y `admin.livePreview.url` generan la misma URL (`src/utilities/generatePreviewPath.ts`) hacia un único funnel `src/pages/website/preview.astro` que valida la sesión y redirige (302) a la ruta real con `?draft=true`; el borrador/locale lo resuelve la página real draft-aware (`[slug].astro`), no una ruta dedicada por colección. Esto sustituye al par `preview/[id].astro` + `/preview/pages/<slug>`, que generaba un 404 (dos segmentos que ninguna ruta matcheaba).

## Requisitos

### R1 — Configuración

- **R1.1** `AdminNavigationOptions.preview?: PreviewFunction`, disponible en `CollectionAdmin` (heredado) y en `Global.admin`.
- **R1.2** Firma: `(doc, options) => string | null | Promise<string | null>`. `doc` son los datos del documento (o del global) que se edita.
- **R1.3** `options`: `{ locale?: string; req: FlexiCmsRequest; token: string | null }`.
- **R1.4** `req` expone `req.flexicms` (Local API) igual que en hooks/access, para que la función pueda construir URLs con datos externos si lo necesita.
- **R1.5** Validación en `validateConfig` (`flexi/config-helpers.ts`, el punto donde FlexiCMS valida la config; `defineConfig` solo compone plugins): `admin.preview` declarado y no-función → error explícito con slug.

### R2 — Resolución de URL

- **R2.1** URL absoluta se usa tal cual; relativa se resuelve contra el origin de la petición en servidor (parity con `req.protocol`/`req.host` de Payload, construido desde la petición entrante).
- **R2.2** La función que devuelve `null`/`undefined` oculta el botón para ese doc/estado.
- **R2.3** Async soportado. Si la función lanza o rechaza, el botón se oculta y se registra warning en el log del servidor; la vista de edición nunca se rompe por un error de preview.

### R3 — Botón en la vista de edición

- **R3.0** Ubicación y mark-up canónico (paridad visual con Payload): en `packages/astro/src/components/admin/DocForm.svelte`, el enlace se renderiza **dentro de `<div class="admin-docform-actions__right">`** de la barra `.admin-docform-actions`, a la derecha y **inmediatamente antes del botón de guardar** (`<button type="submit" class="admin-docform-save">` en la rama con drafts; en la rama sin drafts, antes del `<button type="submit">{t('general.save')}</button>`). El contenedor ya es `display: flex` con `gap: 0.5rem`, así que el botón hereda el espaciado y **no hace falta CSS de layout nuevo**. En globals, `GlobalView.svelte` delega en `DocForm` con `entity="global"`, por lo que comparte el mismo botón, ubicación y contrato de mark-up.
- **R3.0.1** El enlace es un `<a>` (no un `<button>`), sin texto visible (solo icono), con los mismos atributos y forma que Payload:

  ```svelte
  <a
      aria-label={t('form.preview')}
      class="preview-btn"
      href={resolvedUrl}
      id="preview-button"
      target="_blank"
      title={t('form.preview')}
      rel="noopener noreferrer"
  >
      <svg class="icon icon--externalLink" viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg">
          <path class="stroke" d="M16 10.6667V14.6667C16 15.0203 15.8595 15.3594 15.6095 15.6095C15.3594 15.8595 15.0203 16 14.6667 16H5.33333C4.97971 16 4.64057 15.8595 4.39052 15.6095C4.14048 15.3594 4 15.0203 4 14.6667V5.33333C4 4.97971 4.14048 4.64057 4.39052 4.39052C4.64057 4.14048 4.97971 4 5.33333 4H9.33333M16 4L10 10M16 4H12M16 4V8" stroke-linecap="square"></path>
      </svg>
  </a>
  ```

  `aria-label` y `title` salen del catálogo i18n (R5). `rel="noopener noreferrer"` es un endureimiento local — Payload no lo incluye en su snippet — documentado como desviación mínima, no de contrato.

  **El icono no existe aún en el repo**: no hay componente ni estilo `icon--externalLink` (ni el path `M16 10.6667V14.6667…`) fuera de esta spec; `admin.css` no define `.icon .stroke` global y el Admin estiliza sus SVGs de forma scopeada por componente (p. ej. `.icon--logout .stroke` en `LogoutButton.svelte`). Por tanto el SVG se incrusta **literalmente** en `DocForm.svelte` y se acompaña en su bloque `<style>` con la regla local que Payload obtiene de su librería SCSS — sin ella el path no se dibuja como contorno:

  ```css
  .preview-btn .icon--externalLink {
      width: 20px;
      height: 20px;
  }

  .preview-btn .icon--externalLink .stroke {
      fill: none;
      stroke: currentColor;
      stroke-width: 2px;
      stroke-linecap: square;
  }
  ```

  `GlobalView.svelte` reutiliza `DocForm` para globals, por lo que hereda el mismo SVG y la misma regla sin duplicar markup.
- **R3.1** Enlace "Preview" en la isla de edición (`DocForm` compartido para colecciones y, vía `GlobalView`, para globals) cuando `admin.preview` existe, siguiendo R3.0/R3.0.1.
- **R3.2** URL inicial resuelta en servidor durante SSR con el doc guardado (sin flicker, patrón SSR-first del resto del Admin).
- **R3.3** Re-evaluación debounced del estado del formulario (sin guardar) contra el endpoint R4: cambios como un `slug` a medio teclear reflejan la URL nueva sin recargar.
- **R3.4** En colecciones localized, la re-evaluación envía el `locale` activo de la edición.
- **R3.5** El enlace abre en pestaña nueva; no es iframe (esa es la distinción canónica con Live Preview de la referencia).

### R4 — Endpoint interno de resolución

- **R4.1** `POST /api/admin/preview`, auth obligatoria (middleware de `/api/admin/*` ya resuelve la sesión, patrón locked-documents).
- **R4.2** Body JSON: `{ collection?: string; global?: string; id?: string | number; doc: Record<string, unknown>; locale?: string }`; exactamente uno de `collection`/`global`.
- **R4.3** Respuesta `{ url: string | null }` (relativa o absoluta, sin resolver en la respuesta; la resuelve quien renderiza). `404` si el slug no existe o no declara `admin.preview`; `400` si el shape es inválido.
- **R4.4** La función de config nunca se expone al cliente; el endpoint es la única vía de re-evaluación.
- **R4.5** Registrado con `injectRoute` en `packages/astro/src/injector/api.ts` (sin inyección, los archivos bajo `pages/` no se montan en la app del consumidor).
- **R4.6** Sin access específico: basta la sesión del Admin (parity — el botón es un enlace; proteger el contenido es decisión del consumidor).

### R5 — i18n

- **R5.1** Label del botón "Preview" en el catálogo `en`/`es`/`ca`/`fr` de `@flexicms/translations`.

### R6 — Documentación de usuario

- **R6.1** `docs-flexicms/admin/preview.md`: configuración de `admin.preview` y el ejemplo Astro de Draft Preview en dos variantes — co-ubicada (misma app Astro; auth por sesión, sin secret, `getFlexicms().find({ draft: true })`) y separada (endpoint `/preview` con `previewSecret` + cookie de draft mode + `draft: true`). `templates/basic` como referencia runnable.

### R7 — Verificación

- **R7.1** Unit de config: tipado/validación de `admin.preview` no-función y presencia en Collection/Global.
- **R7.2** `test/astro/ssr/admin-preview.spec.ts`: botón renderizado con URL resuelta, oculto con `null`, re-evaluación debounced contra el endpoint, auth obligatoria del endpoint y rutas inyectadas.
- **R7.3** Script `pnpm test:preview` en verde, typecheck de core/astro y build de `templates/basic`.

## Definition of Done

- [x] R1: `preview` tipado en `AdminNavigationOptions` (Collection y Global) y validado en `validateConfig`. Evidencia: F1; `packages/core/src/flexi/types.ts` (`PreviewFunction`/`PreviewOptions`, `AdminNavigationOptions.preview`), `packages/core/src/flexi/config-helpers.ts` (`validateAdminNavigation`), `test/core/unit/admin-preview.unit.spec.ts` (3 tests), `pnpm --filter @flexicms/core typecheck`.
- [x] R2: resolución absoluta/relativa, condicional `null` y errores de la función sin romper la vista. Evidencia: F2; `packages/core/src/flexi/preview.ts` (`resolvePreviewUrl`/`resolvePreviewHref`), `test/core/unit/admin-preview.unit.spec.ts` (7 tests), `test/astro/ssr/admin-preview.spec.ts`.
- [x] R3: botón en `DocForm` (colecciones y, vía `GlobalView`, globals) con URL inicial SSR y re-evaluación debounced con estado sin guardar; mark-up y ubicación canónicos (`a.preview-btn#preview-button` dentro de `.admin-docform-actions__right`, antes de `.admin-docform-save`). Evidencia: F3; `packages/astro/src/components/admin/DocForm.svelte`, `GlobalView.svelte` (adaptador a `DocForm` con `entity="global"`), `lib/admin/document-endpoints.ts` (`documentPreviewPayload`), `lib/preview-server.ts`, `lib/preview-client.ts`, vistas `c/[collection]/[id].astro` y `g/[global].astro`, `test/astro/ssr/admin-preview.spec.ts` (5 tests de Admin).
- [x] R4: `POST /api/admin/preview` con auth, shape validado, inyección en `injector/api.ts`. Evidencia: F2; `packages/astro/src/pages/api/admin/preview.ts`, `packages/astro/src/injector/api.ts`, `test/astro/ssr/admin-preview.spec.ts` (7 tests del endpoint: 401/400/404, colección/global, token, reject, ruta inyectada).
- [x] R5: catálogos `en`/`es`/`ca`/`fr` (`form.preview`: Preview/Vista previa/Previsualització/Aperçu). Evidencia: F3; `packages/translations/src/languages/{en,es,ca,fr}.ts`, `test/astro/ssr/admin-preview.spec.ts`, `pnpm --filter @flexicms/translations test` (10/10).
- [x] R6: `docs-flexicms/admin/preview.md` con las dos variantes Astro y ejemplo en `templates/basic`. Evidencia: F4; `docs-flexicms/admin/preview.md`, `docs-flexicms/README.md` (índice), `templates/basic/src/collections/pages.ts`, `templates/basic/src/utilities/generatePreviewPath.ts`, `templates/basic/src/pages/website/preview.astro` (funnel único compartido con Live Preview, corrección 2026-12-15), `templates/basic/src/pages/website/[slug].astro` (ruta real draft-aware), `templates/basic/src/middleware.ts`, `test/astro/ssr/admin-preview.spec.ts` (3 tests de docs/ejemplo/script).
- [x] R7: `pnpm test:preview`, typecheck core/astro y build del template en verde; `spec.md` (DoD), `plan.md`/`tasks.md` (Estado) y tabla de `specs/README.md` actualizados en el mismo commit. Evidencia: F4; `pnpm test:preview` 22/22, `pnpm test` 699/699 (41 skipped), `pnpm --filter @flexicms/{core,astro} typecheck`, `pnpm --dir templates/basic typecheck/build`, `pnpm --filter @flexicms/translations test` 10/10.

## Fuera de alcance

- **Live Preview** (iframe + `window.postMessage` dentro del Admin, breakpoints, `admin.livePreview`): spec propia sobre `docs/live-preview/`.
- El endpoint de draft mode del consumidor (`previewSecret`, cookie de draft mode, queries `draft: true` en páginas del usuario): patrón documentado, no runtime de FlexiCMS.
- Custom components del slot `previewButton` de la Edit View (`docs/custom-components/edit-view`): llega con la spec de custom views.
- GraphQL (FlexiCMS no expone GraphQL).

## Decisiones y límites

- Parity total con Payload confirmada por decisión explícita: la URL se re-evalúa con cambios **sin guardar** (endpoint interno), no solo al cargar con el doc guardado.
- `token` = JWT de la sesión actual; no se genera ningún token específico de preview.
- El endpoint interno evalúa la función tal cual la escribió el usuario: FlexiCMS no interpreta ni restringe la URL devuelta (misma confianza que cualquier función de config).
- La variante co-ubicada (CMS y frontend en el mismo proyecto Astro) es el caso canónico de FlexiCMS; `previewSecret` queda como opción documentada para frontends separados, no como mecanismo del core.
