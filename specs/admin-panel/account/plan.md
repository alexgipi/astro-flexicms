# Plan Perfil de cuenta del Admin — FlexiCMS

- **Última actualización:** 2026-11-16
- **Estado:** completado.

## Análisis y enfoque

- No existía ruta de cuenta pese a que `AdminLayout.astro` ya enlazaba a `/admin/account`.
- La nueva página resuelve la colección admin con `getAdminUserCollection`, deriva el ID exclusivamente de `Astro.locals.user` y reutiliza la lógica de lectura, acceso, población de relaciones/joins y metadatos del formulario normal de edición.
- Se añade `AccountSettings.svelte` después de `DocForm`: reutiliza `LanguageSelector` para conservar la persistencia existente y usa `RadioField` para el tema local, inicializado en `light`.
- El selector se retira del pie de `Sidebar.svelte`; `LogoutButton` y el selector de `AuthLayout` permanecen.
- Los textos de la sección se incorporan a los catálogos `en`, `es`, `ca` y `fr`.

## Evidencia

- Ruta: `packages/astro/src/pages/admin/account.astro`; registro: `packages/astro/src/injector/admin.ts`.
- UI: `packages/astro/src/components/admin/AccountSettings.svelte`; traducciones: `packages/translations/src/languages/*.ts`.
- Test: `test/astro/ssr/admin-account.spec.ts`.
- Verificación: `pnpm --filter flexicms-test-suite exec vitest run astro/ssr/admin-account.spec.ts` y `pnpm --filter @flexicms/astro typecheck`.
