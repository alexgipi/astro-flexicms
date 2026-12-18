# Tasks Perfil de cuenta del Admin — FlexiCMS

- **Última actualización:** 2026-12-18
- **Estado:** completado.

## Fase 1 — Ruta y formulario ✅

- [x] Registrar `/admin/account` en el injector del Admin.
- [x] Resolver la colección admin configurada y usar solo el ID de `Astro.locals.user`.
- [x] Reutilizar acceso SSR, formulario estándar, relaciones/joins, versiones y transformaciones de upload.
- [x] Añadir estados sin colección o documento accesible.

## Fase 2 — Preferencias y traducciones ✅

- [x] Añadir la sección de preferencias después del formulario.
- [x] Mover `LanguageSelector` de la sidebar a la cuenta; mantener logout y selector de AuthLayout.
- [x] Añadir radio de tema Automatic/Light/Dark con persistencia en cookie (`automatic` por defecto).
- [x] Añadir traducciones `en`/`es`/`ca`/`fr`.

## Fase 3 — Sistema de tema claro/oscuro ✅

- [x] Centralizar preferencias de tema (`ADMIN_THEME_PREFERENCES`, normalización) en `@flexicms/core/preferences`.
- [x] Resolver tema en SSR con cookie + `Sec-CH-Prefers-Color-Scheme` (`resolveAdminThemeFromRequest`).
- [x] Renderizar `data-theme` y `data-theme-preference` en `AdminLayout`, `AuthLayout` y `unauthorized`, con bootstrap inline `AdminThemeInit`.
- [x] Aplicar el tema inmediatamente al cambiar el radio y persistir la cookie vía `/api/admin/preferences`.
- [x] Completar `admin.css` con variables `--diff-*` de light y bloque dark de Payload (elevaciones, colores de estado, theme vars y `color-scheme`).
- [x] Adaptar `--admin-*` y componentes del Admin a variables de tema para dark mode.

## Fase 4 — Verificación ✅

- [x] Test SSR para ruta autenticada, vinculación al usuario actual y controles de preferencias.
- [x] Test de resolución de tema, endpoint de preferencias, layouts y variables CSS.
- [x] `pnpm --filter flexicms-test-suite exec vitest run astro/ssr/admin-account.spec.ts astro/ssr/admin-theme.spec.ts astro/ssr/admin-i18n-ssr.spec.ts`.
- [x] `pnpm --filter @flexicms/core typecheck` y `pnpm --filter @flexicms/astro typecheck`.
- [x] Verificación en navegador de `/admin/account` y `/admin/login` con light, dark, automatic y recarga.
