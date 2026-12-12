# Tasks Perfil de cuenta del Admin — FlexiCMS

- **Última actualización:** 2026-11-16
- **Estado:** completado.

## Fase 1 — Ruta y formulario ✅

- [x] Registrar `/admin/account` en el injector del Admin.
- [x] Resolver la colección admin configurada y usar solo el ID de `Astro.locals.user`.
- [x] Reutilizar acceso SSR, formulario estándar, relaciones/joins, versiones y transformaciones de upload.
- [x] Añadir estados sin colección o documento accesible.

## Fase 2 — Preferencias y traducciones ✅

- [x] Añadir la sección de preferencias después del formulario.
- [x] Mover `LanguageSelector` de la sidebar a la cuenta; mantener logout y selector de AuthLayout.
- [x] Añadir radio de tema Automatic/Light/Dark con Light inicial y sin persistencia.
- [x] Añadir traducciones `en`/`es`/`ca`/`fr`.

## Fase 3 — Verificación ✅

- [x] Test SSR para ruta autenticada, vinculación al usuario actual y controles de preferencias.
- [x] `pnpm --filter flexicms-test-suite exec vitest run astro/ssr/admin-account.spec.ts`.
- [x] `pnpm --filter @flexicms/astro typecheck`.
