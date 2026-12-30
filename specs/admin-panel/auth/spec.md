# Spec Autenticación del Admin Panel — FlexiCMS

- **Referencia:** autenticación del Admin Panel de Payload CMS (login, logout, forgot/reset password, verify email y protección de `/admin`).
- **Ámbito:** UI de autenticación del Admin Panel: página de login, logout, forgot-password, reset-password y verify, menú de usuario en el header, y guarda de las rutas `/admin/*`. Incluye la opción de config `admin.user` para designar la colección de autenticación del panel. **`admin.autoLogin` y `admin.autoRefresh` quedan fuera de este contrato**: se rigen por `specs/authentication/` (§9, I1–I6) y esta spec no duplica requisitos (no hay R11/R12 propios); `login.astro`/`LoginForm` solo consumen el `prefill` y `AdminLayout` monta el componente cliente de refresco.
- **Última actualización:** 2026-12-30
- **Dependencias:** `specs/authentication` (endpoints REST de auth, `admin.autoLogin`/`admin.autoRefresh` y hardening de sesiones) y `specs/admin-panel/dashboard` (shell del admin: `AdminLayout`, `Sidebar`, `Dashboard`).

## Contexto

Los endpoints de autenticación ya existen y están verificados: `POST /api/{col}/login`, `logout`, `forgot-password`, `reset-password`, `GET /api/{col}/me` y `POST /api/{col}/verify/{token}` (`src/lib/auth/operations.ts`). La cookie `flexicms-token` es HttpOnly y se setea/limpia desde las respuestas.

Sin embargo, la UI del admin no tiene puerta de entrada: no hay login, no hay logout, no hay reset/verify, y las páginas `/admin/*` renderizan datos del servidor sin comprobar sesión (`src/middleware.ts` solo actúa en `/api/*`). La propia `specs/authentication/spec.md` deja esta UI fuera de alcance y delega su contrato a `specs/admin-panel`.

Los emails por defecto ya enlazan a `/admin/verify/{token}` y `/admin/reset/{token}` (`src/lib/auth/email.ts`), por lo que las rutas de esta spec deben coincidir con esos enlaces.

## Requisitos

### R1 — Config `admin.user`

- **R1.1** Añadir `admin?: { user?: string }` a `FlexiCmsConfig` en `src/lib/flexi/types.ts`.
- **R1.2** Helper `getAdminUserCollection()` (en `src/lib/collections.ts`, reutilizando `getCollection` para resolver los campos de auth): si `admin.user` está definido, devuelve esa colección; si no, la primera colección con `auth` (fallback fiel a Payload); si no hay ninguna colección con `auth`, devuelve `undefined`.
- **R1.3** Validación en `src/lib/flexi/config-helpers.ts`: si `admin.user` está definido, la colección debe existir y tener `auth` habilitado. Error en caso contrario.

### R2 — Protección de rutas `/admin/*`

- **R2.1** En `src/middleware.ts`, cuando el pathname empieza por `/admin` y existe colección admin (`getAdminUserCollection()`), resolver el usuario con `resolveRequestUser` y rellenar `context.locals.user/strategy/sid`.
- **R2.2** Si no hay usuario autenticado y la ruta no es pública → `302` a `/admin/login?redirect=<pathname + search>`.
- **R2.3** Rutas públicas (no requieren sesión): `/admin/login`, `/admin/logout`, `/admin/forgot-password`, `/admin/reset/[token]`, `/admin/verify/[token]` y `/admin/unauthorized`. El resto de `/admin/*` queda protegido.
- **R2.4** Si ya hay sesión y se visita `/admin/login` → `302` al `redirect` local o a `/admin`.
- **R2.5** Si no hay colección admin (ninguna colección con `auth`), la guarda no se aplica: el panel queda accesible (auth es opcional).
- **R2.6** La rama de `/api/*` del middleware no cambia (resolución, CSRF y CORS intactos).
- **R2.7** Si hay sesión pero `access.admin` no concede acceso, redirigir a `/admin/unauthorized`; las denegaciones de la API conservan su respuesta JSON 403.

### R3 — Página de login `/admin/login`

- **R3.1** Formulario email/password (`LoginForm.svelte`, isla `client:load`) que hace `POST /api/{adminCol}/login`.
- **R3.2** En 200 → `window.location.assign(redirectSeguro)` donde el redirect por defecto es `/admin`.
- **R3.3** Mensajes de error diferenciados: 401 credenciales inválidas, 403 email no verificado, 423 cuenta bloqueada, otros → error genérico.
- **R3.4** Validación del `redirect`: solo rutas locales que empiecen por `/` y no por `//` ni `/\`; en caso contrario `/admin`.
- **R3.5** Link a `/admin/forgot-password`.
- **R3.6** Si ya hay sesión, la página redirige sin mostrar el formulario (garantizado por R2.4 en middleware).

### R4 — Logout

- **R4.1** `LogoutButton.svelte` es un enlace a `/admin/logout`, situado en el footer de `Sidebar.svelte` y visible para usuarios autenticados.
- **R4.2** La ruta `GET /admin/logout` ejecuta el logout del servidor para la colección admin, limpia cookie/sesión y redirige a `/admin/login`; el endpoint REST `POST /api/{adminCol}/logout` permanece disponible.

### R5 — Página de forgot-password `/admin/forgot-password`

- **R5.1** Formulario email (`ForgotPasswordForm.svelte`) que hace `POST /api/{adminCol}/forgot-password`.
- **R5.2** Mostrar siempre un mensaje genérico de éxito (anti-enumeración), independientemente de si el email existe.
- **R5.3** Link a `/admin/login`.

### R6 — Página de reset-password `/admin/reset/[token]`

- **R6.1** Lee el token de `Astro.params.token` y lo pasa al formulario (`ResetPasswordForm.svelte`).
- **R6.2** Formulario nueva contraseña + confirmación con validación mínima (no vacía, coincidente).
- **R6.3** `POST /api/{adminCol}/reset-password` con `{ token, password }`; en 200 la API ya auto-loguea (setea cookie) → navegar a `/admin`.
- **R6.4** Token inválido/expirado (400) → estado de error con link a `/admin/forgot-password`.
- **R6.5** Link a `/admin/login`.

### R7 — Página de verify `/admin/verify/[token]`

- **R7.1** Lee el token de `Astro.params.token` y lo pasa a `VerifyPanel.svelte`.
- **R7.2** Al montar, `POST /api/{adminCol}/verify/{token}` → estado éxito/error con link a `/admin/login`.

### R8 — Menú de usuario en el header

- **R8.1** `AdminLayout.astro` muestra el usuario actual (`Astro.locals.user`): valor de `admin.useAsTitle` de la colección admin si existe y está presente, si no `email`.
- **R8.2** Incluye `LogoutButton`.
- **R8.3** La sidebar conserva el botón de logout, pero no aloja el selector de idioma; la ubicación de este selector en `/admin/account` se define en `specs/admin-panel/account/`.

### R9 — Layout y estilos

- **R9.1** `AuthLayout.astro` (nuevo): shell centrado tipo tarjeta, sin sidebar, con la marca (`flexicmsConfig.name`); reutiliza `src/styles/admin.css`.
- **R9.2** Las páginas de login/forgot/reset/verify usan `AuthLayout`; el resto del admin sigue usando `AdminLayout`.
- **R9.3** Estados de carga y error visibles; estilos coherentes con las variables `--admin-*` y responsive.

### R10 — Página de acceso denegado `/admin/unauthorized`

- **R10.1** La ruta renderiza una página HTML con estado 403, diseño de pantalla completa y un mensaje explicando que el usuario no tiene acceso al panel.
- **R10.2** Incluye un botón traducido que cierra la sesión mediante `/admin/logout`.
- **R10.3** Título de página, descripción, botón y meta title están traducidos para `en`, `es`, `ca` y `fr`, y respetan el idioma Admin activo.

## Criterios de aceptación (Definition of Done)

- [x] R1: `admin.user` tipado, helper y validación; fallback a la primera colección con `auth`.
- [x] R2: sin sesión, cualquier `/admin/*` protegido redirige a login preservando el destino; login cuando ya hay sesión redirige al panel; `/api/*` sin regresión.
- [x] R3: login correcto entra al panel; 401/403/423 con mensajes distintos; redirect saneado.
- [x] R4: logout limpia la cookie y vuelve a login.
- [x] R5: forgot muestra siempre el mensaje genérico.
- [x] R6: reset válido auto-loguea y entra a `/admin`; token inválido muestra error (400).
- [x] R7: verify muestra éxito o error (página servida; API 404 si `verify` no está habilitado).
- [x] R8: el header muestra el usuario y el footer del sidebar permite cerrar sesión; el idioma se configura en `/admin/account` (contrato en `specs/admin-panel/account/`).
- [x] R9: layout de auth centrado y coherente; `pnpm astro build` y `pnpm exec tsc --noEmit` limpios.
- [x] R10: `/admin/unauthorized` muestra el rechazo de acceso en HTML, ofrece logout y localiza todos sus textos para los cuatro idiomas integrados.

## Fuera de alcance

- Access control del CRUD REST: la guarda protege la UI, no la API (brecha aparte).
- Endurecer `/api/admin/preferences` con sesión.
- i18n general del Admin, transporte SMTP real y 2FA/TOTP.
- Login con `username` como flujo general del Admin (la config `loginWithUsername` existe, pero el formulario de esta spec es email/password; el soporte de `username` en `LoginForm` solo existe para el prefill de `admin.autoLogin`, definido en `specs/authentication/` §9).
- `admin.autoLogin` y `admin.autoRefresh` (contrato en `specs/authentication/` §9, I1–I6; ver `docs-flexicms/authentication/auto-login-auto-refresh.md`).

## Desviaciones del contrato

- `admin.user` acepta solo un string (slug); Payload admite también una función. Se documenta como desviación consciente para mantener la config declarativa.
- La guarda se implementa en `src/middleware.ts` (Astro), no en un `admin.user`-aware router de Payload; conceptualmente equivalente para el panel de FlexiCMS.
- **`{#if}` roto en Astro 7.3.1 (compiler-rs 0.4.0)**: `{#if expr}` en plantillas `.astro` lanza `[CompilerError] Expected \`in\` but found \`Identifier\``. Los condicionales de estas páginas usan la forma expresión `{cond ? (…) : (…)}` (la del resto del repo). Detalle en `tasks.md`.
