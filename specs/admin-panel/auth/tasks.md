# Tasks Autenticación del Admin Panel — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-30
- **Estado:** completado (Fases 1–7). `admin.autoLogin`/`admin.autoRefresh` fuera de alcance: contrato en `specs/authentication/` §9 (I1–I6), sin R11/R12 locales.

## Fase 0 — Docs de la spec ✅

- [x] `specs/admin-panel/auth/spec.md`
- [x] `specs/admin-panel/auth/plan.md`
- [x] `specs/admin-panel/auth/tasks.md`

## Fase 1 — Config `admin.user` (R1) ✅

- [x] `src/lib/flexi/types.ts`: `FlexiCmsConfig.admin?: { user?: string }` (+ `AdminConfig`)
- [x] `src/lib/collections.ts`: `getAdminUserCollection()` (admin.user → primera colección con auth → undefined)
- [x] `src/lib/flexi/config-helpers.ts`: validar `admin.user` (existe + `auth`)

## Fase 2 — Guarda `/admin/*` (R2) ✅

- [x] `src/middleware.ts`: resolver usuario admin en rutas `/admin`
- [x] Rutas públicas: `/admin/login`, `/admin/logout`, `/admin/forgot-password`, `/admin/reset/*`, `/admin/verify/*`
- [x] Sin sesión → 302 a `/admin/login?redirect=<path+search>`
- [x] Con sesión en `/admin/login` → 302 a destino seguro o `/admin`
- [x] Sin colección admin → no aplicar guarda
- [x] Ramas `/api/*` intactas (CORS/CSRF/resolución verificadas)

## Fase 3 — Layouts (R8/R9) ✅

- [x] `src/layouts/AuthLayout.astro` (tarjeta centrada, marca, `admin.css`)
- [x] `src/layouts/AdminLayout.astro`: usuario actual en header; logout en footer del sidebar (selector de idioma trasladado a `/admin/account`, ver `specs/admin-panel/account/`)
- [x] `src/components/admin/LogoutButton.svelte`

## Fase 4 — Login/logout (R3/R4) ✅

- [x] `src/pages/admin/login.astro` con saneo de `redirect`
- [x] `src/components/admin/LoginForm.svelte` (email/password, 401/403/423, link a forgot)
- [x] `GET /admin/logout` ejecuta logout en servidor y redirige a `/admin/login`; enlace desde el sidebar

## Fase 5 — Forgot/reset/verify (R5/R6/R7) ✅

- [x] `src/pages/admin/forgot-password.astro` + `ForgotPasswordForm.svelte` (mensaje genérico)
- [x] `src/pages/admin/reset/[token].astro` + `ResetPasswordForm.svelte` (confirmación, auto-login, token inválido)
- [x] `src/pages/admin/verify/[token].astro` + `VerifyPanel.svelte`

## Fase 6 — Verificación (DoD) ✅

- [x] Sin sesión: `/admin`, `/admin/c/posts`, `/admin/g/site_settings` → redirect a login con `redirect`
- [x] Login 200 → entra; 401/403/423 con mensajes distintos (verificado 401; 403/423 en spec auth)
- [x] `redirect` externo (`https://…`, `//evil`) se ignora → `/admin`
- [x] Con sesión, `/admin/login` → `/admin`
- [x] Logout limpia cookie y vuelve a login
- [x] Forgot: mensaje genérico para email existente e inexistente
- [x] Reset: token válido auto-loguea → `/admin`; token inválido → 400 (página muestra error)
- [x] Verify: página 200 con token (API devuelve 404 si `verify` no está habilitado)
- [x] Header muestra el usuario; el footer del sidebar incluye enlace de logout y el selector de idioma está en `/admin/account`
- [x] `/api/*` sin regresión (login/me/logout/reset/forgot por API funcionando)
- [x] `pnpm astro build` y `pnpm exec tsc --noEmit` limpios

## Alcance posterior (no forma parte de esta spec)

- `admin.autoRefresh` y `admin.autoLogin` (incluido `prefillOnly` en `LoginForm`) se implementan y verifican bajo `specs/authentication/` §9 (I1–I6): `test/core/unit/admin-auth-options.unit.spec.ts`, `test/astro/ssr/admin-auto-auth.spec.ts`, `docs-flexicms/authentication/auto-login-auto-refresh.md`.

## Notas de verificación

- Dev server en background: `pnpm astro dev status|logs|stop`; logs en `.astro/dev.log`.
- Colección admin de la config actual: `users` (fallback, al no definir `admin.user`).
- Usuario de prueba en dev DB: `alex@example.com` (password `new-pass-456`).
- Rutas de email: `/admin/verify/{token}` y `/admin/reset/{token}`.
- Tras las pruebas, limpiar cualquier documento/estado creado para verificar.

## Incidencias del compilador (Astro 7.3.1, compiler-rs 0.4.0)

- **`{#if}` NO funciona** en plantillas `.astro` de este proyecto: `{#if x}` (incluso con un solo identificador, en una línea, sin `{:else}`, dentro o fuera de componentes) lanza `[CompilerError] Expected \`in\` but found \`Identifier\``. Verificado con páginas de prueba aisladas.
- Mitigación usada: **forma expresión** `{cond ? (…) : (…)}` / `{cond && (…)}`, que es la que ya usa el resto del repo (`src/pages/admin/c/[collection].astro`). Para ramas con varios hermanos, `<Fragment>` funciona sin import.
- Considerar una spec/issue aparte para investigar (posible bug del compiler-rs o configuración de frontmatter); mientras tanto, evitar `{#if}` en `.astro` nuevo.

## Fase 7 — Acceso denegado e i18n ✅

- [x] `/admin/unauthorized` inyectada como ruta pública; el middleware redirige allí cuando un usuario autenticado no tiene acceso `admin`.
- [x] Página HTML 403 con título, descripción y acción de logout hacia `/admin/logout`.
- [x] Claves de la página traducidas en `en`, `es`, `ca` y `fr`.
- [x] Tests SSR de ruta/guarda y catálogo de traducciones; typecheck de `@flexicms/astro` y tests de `@flexicms/translations`.
