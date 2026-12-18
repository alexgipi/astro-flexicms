# Plan Perfil de cuenta del Admin — FlexiCMS

- **Última actualización:** 2026-12-18
- **Estado:** completado.

## Análisis y enfoque

- No existía ruta de cuenta pese a que `AdminLayout.astro` ya enlazaba a `/admin/account`.
- La página resuelve la colección admin con `getAdminUserCollection`, deriva el ID exclusivamente de `Astro.locals.user` y reutiliza la lógica de lectura, acceso, población de relaciones/joins y metadatos del formulario normal de edición.
- `AccountSettings.svelte` se añade después de `DocForm`: reutiliza `LanguageSelector` y usa `RadioField` para el tema. Al cambiar el radio aplica `data-theme` en `document.documentElement` y persiste la preferencia (`automatic`/`light`/`dark`) con `PUT /api/admin/preferences` en la cookie `flexicms-admin-theme`.
- El tema sigue el modelo de Payload: `resolveAdminThemeFromRequest` lee la cookie y, en modo automático, `Sec-CH-Prefers-Color-Scheme`; `AdminLayout`, `AuthLayout` y `unauthorized` renderizan `data-theme`/`data-theme-preference`. `AdminThemeInit.astro` corrige en cliente con `prefers-color-scheme` si falta el hint y escucha cambios del sistema mientras la preferencia sea automática.
- `packages/astro/src/styles/admin.css` incorpora las 12 variables `--diff-*` que faltaban en light mode, el bloque `html[data-theme="dark"]` completo de Payload (elevaciones, success/warning/error, theme vars, `color-scheme`) y overrides dark para las variables propias `--admin-*`; además se sustituyen colores hardcodeados de componentes admin por variables del tema.
- Los textos de la sección se incorporan a los catálogos `en`, `es`, `ca` y `fr`.

## Evidencia

- Ruta: `packages/astro/src/pages/admin/account.astro`; registro: `packages/astro/src/injector/admin.ts`.
- Tema: `packages/astro/src/lib/admin-theme.ts`, `packages/astro/src/components/admin/AdminThemeInit.astro`, `packages/core/src/preferences.ts`, `packages/astro/src/pages/api/admin/preferences.ts`.
- Layouts: `packages/astro/src/layouts/AdminLayout.astro`, `packages/astro/src/layouts/AuthLayout.astro`, `packages/astro/src/pages/admin/unauthorized.astro`.
- UI: `packages/astro/src/components/admin/AccountSettings.svelte`; estilos: `packages/astro/src/styles/admin.css`; traducciones: `packages/translations/src/languages/*.ts`.
- Tests: `test/astro/ssr/admin-account.spec.ts`, `test/astro/ssr/admin-theme.spec.ts`.
- Verificación: `pnpm --filter flexicms-test-suite exec vitest run astro/ssr/admin-account.spec.ts astro/ssr/admin-theme.spec.ts astro/ssr/admin-i18n-ssr.spec.ts`, `pnpm --filter @flexicms/core typecheck`, `pnpm --filter @flexicms/astro typecheck` y prueba manual en navegador (dark, light, automatic, recarga y `prefers-color-scheme`).
