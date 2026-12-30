# Plan Autenticación del Admin Panel — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-12-30
- **Estado:** completado (Fases 1–7). `admin.autoLogin`/`admin.autoRefresh` fuera de alcance: contrato en `specs/authentication/` §9 (I1–I6), sin R11/R12 locales.

## Estado actual (implementado)

- Endpoints de auth completos y verificados en `src/lib/auth/operations.ts`: `login` (200 con cookie `flexicms-token`; 401 `Invalid Credentials`, 403 `Email not verified.`, 423 `Account locked…`), `logout` (200 + limpia cookie), `forgot-password` (siempre `{ message: 'Success' }`), `reset-password` (auto-loguea y setea cookie; 400 si token inválido), `verify/[token]` (200/400) y `me`.
- `src/middleware.ts` resuelve `locals.user/strategy/sid` en `/admin/*`; las rutas protegidas redirigen a login si falta sesión y a `/admin/unauthorized` si `access.admin` no concede acceso. La rama `/api/*` conserva resolución/CSRF/CORS.
- Shell del admin: `AdminLayout.astro` (header con marca + usuario, sidebar, slot), `Sidebar.svelte` (logout en el footer; el selector de idioma se trasladó a `/admin/account`, ver `specs/admin-panel/account/`), `Dashboard.svelte`, `CollectionView.svelte`, `GlobalView.svelte`; páginas `src/pages/admin/{index,c/[collection],c/[collection]/[id],g/[global]}.astro`.
- `FlexiCmsConfig` (`src/lib/flexi/types.ts`) incluye `admin.user`; `validateConfig` valida que apunte a una colección con auth.
- `getAdminUserCollection()` resuelve la colección que protege el Admin; `getCollection(slug)` resuelve sus campos de auth y `getDb()` devuelve el adaptador.
- Emails por defecto enlazan a `${serverURL}/admin/verify/${token}` y `${serverURL}/admin/reset/${token}` (`src/lib/auth/email.ts`).
- Estilos: `src/styles/admin.css` define variables `--admin-*`; los componentes usan estilos scoped.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | No existe `admin.user` ni forma de saber qué colección auth protege el panel | R1 | La guarda no puede resolver el usuario admin |
| G2 | El middleware ignora `/admin/*`; las páginas renderizan sin sesión | R2 | El panel queda completamente abierto |
| G3 | No hay página ni formulario de login | R3 | No se puede iniciar sesión desde la UI |
| G4 | No hay logout en la UI | R4 | No se puede cerrar sesión desde el panel |
| G5 | No hay páginas de forgot/reset/verify | R5–R7 | Los enlaces de los emails caen en 404 |
| G6 | El header no muestra usuario ni logout | R8 | Sin contexto de sesión en la UI |

## Enfoque de implementación

- **G1**: `src/lib/flexi/types.ts` → `FlexiCmsConfig.admin?: { user?: string }`. En `src/lib/collections.ts`, `getAdminUserCollection()`: usa `getCollection(config.admin?.user)` si está definido; si no, `config.collections.find(c => c.auth)`; devuelve `undefined` si no hay auth. En `config-helpers.ts`, dentro de `validateConfig`, validar `admin.user` (existe + `auth`).
- **G2**: en `src/middleware.ts`, antes del retorno temprano por `/api`, resolver la sesión y proteger las páginas `/admin`:
  - `PUBLIC_ADMIN_PATHS` incluye las rutas públicas de auth y `/admin/unauthorized`; prefijos públicos `/admin/reset/`, `/admin/verify/`.
  - Si `adminCol` existe y el path no es público: `resolveRequestUser(request, adminCol, flexicmsConfig, getDb())`; si `resolution.user` → asignar `locals` y `next()`; si no → `Response.redirect(new URL('/admin/login?redirect=' + encodeURIComponent(path+search), url), 302)`.
  - Si el usuario está autenticado y `access.admin` no es `true`, redirigir a `/admin/unauthorized`.
  - Si el path es público, `next()` (y en `/admin/login` con usuario → redirect a destino seguro o `/admin`).
  - Mantener la rama `/api` intacta.
- **G3/G5**: nuevas páginas Astro con `AuthLayout`:
  - `src/pages/admin/login.astro`: lee `redirect` de `Astro.url.searchParams`, sanea (solo local) y pasa `collection`, `redirect` a `LoginForm.svelte`.
  - `src/pages/admin/forgot-password.astro` → `ForgotPasswordForm.svelte`.
  - `src/pages/admin/reset/[token].astro` → `ResetPasswordForm.svelte` con `token`.
  - `src/pages/admin/verify/[token].astro` → `VerifyPanel.svelte` con `token`.
- **G4/G6**: `AdminLayout.astro` pasa el estado autenticado al sidebar; `LogoutButton.svelte` enlaza con `/admin/logout`, que invoca la operación de logout y redirige a login.
- **UI**: componentes Svelte 5 con estados `loading`/`error`/`success`; el logout del Admin se realiza en servidor mediante navegación a `/admin/logout`.
- **AuthLayout**: `src/layouts/AuthLayout.astro` centra una tarjeta con la marca; importa `admin.css`.
- **R10**: ruta pública `src/pages/admin/unauthorized.astro`, registrada en el injector; renderiza mensaje y logout con catálogo i18n completo para los idiomas integrados.

## Orden sugerido

1. Docs de la spec (`spec.md`, `plan.md`, `tasks.md`).
2. G1: tipos + `getAdminUserCollection` + validación.
3. G2: guarda `/admin` en middleware.
4. G6/Fase 3: `AuthLayout` + header de `AdminLayout` con usuario y logout.
5. G3/G4: login y logout.
6. G5: forgot/reset/verify.
7. Verificación (flujos + build + `tsc`).

## Riesgos

- **Open redirect** en `redirect=`: sanear en la página y en el middleware; solo rutas que empiecen por `/` y no por `//` ni `/\`.
- **Bucles de redirección**: excluir explícitamente las rutas públicas del guard y cubrir `/admin/login` ya autenticado.
- **Acceso denegado**: `/admin/unauthorized` debe ser pública para que el redirect de `access.admin` no vuelva a entrar en la guarda.
- **`resolveRequestUser` con Origin**: en navegación GET no hay `Origin`, así que el CSRF de cookie no bloquea; verificar que una navegación con Origin mismo-origen tampoco se bloquee.
- **`admin.user` inválido**: validar en `validateConfig` (que ya corre en `ensureSchema`).
- **Regresión en `/api/*`**: la guarda es una rama nueva; no tocar la lógica existente de resolución/CSRF/CORS.
- **`Build` estático**: las páginas admin se sirven en SSR (`prerender = false` implícito en output server); confirmar que las nuevas rutas son dinámicas.
- **Islas y cookie**: `fetch` del navegador same-origin envía la cookie HttpOnly por defecto; no usar `credentials: 'omit'`.

## Deuda conocida

- **Verificación de email desactivada en la config de la app.** El flujo `/auth/verify/:token` está implementado y cubierto (`spec.md` R6, `tasks.md` Fase 5), pero `src/collections/users.ts` mantiene `auth.verify` **comentado**: registrarse no envía email de confirmación y ninguna cuenta queda en estado "no verificado". El bloque comentado (asunto + HTML con el enlace de confirmación) es la referencia de cómo reactivarlo.
  - Decisión (2026-06): dejarlo comentado por ahora y registrarlo acá en lugar de borrarlo o reactivarlo a ciegas.
  - Para reactivarlo: el adapter de email debe entregar de verdad en el entorno, la colección debe usar el campo de verificación y hacen falta tests de registro → email → verificación (hoy `pnpm test:joins` valida el caso sin verificación).
