# Spec Perfil de cuenta del Admin — FlexiCMS

- **Referencia:** página de cuenta y preferencias del Admin de Payload CMS.
- **Ámbito:** ruta `/admin/account`, formulario de perfil del usuario autenticado y preferencias de idioma/tema del Admin.
- **Última actualización:** 2026-12-18
- **Dependencias:** `specs/admin-panel/auth` (resolución de sesión y colección `admin.user`), `specs/admin-panel/collection-form` (formulario de edición), `specs/i18n` (idioma del Admin).

## Requisitos

### R1 — Ruta y perfil autenticado

- **R1.1** Existe la ruta SSR `/admin/account`, protegida por la guarda general `/admin/*`.
- **R1.2** La página resuelve la colección de autenticación mediante `getAdminUserCollection()` y obtiene el documento usando únicamente el ID de `Astro.locals.user`; no acepta un ID de usuario desde la URL.
- **R1.3** El perfil reutiliza `DocForm` y el pipeline del formulario de edición de colección: acceso de lectura/actualización, metadatos de campos, campos ocultos, relaciones/joins y las capacidades configuradas para el documento.
- **R1.4** La cabecera y el breadcrumb identifican el perfil desde la colección de autenticación. Si no existe colección/documento accesible, se presenta el estado de no encontrado sin exponer otro usuario.

### R2 — Preferencias de FlexiCMS

- **R2.1** Debajo del formulario de perfil aparece una sección «Configuración de FlexiCMS».
- **R2.2** La sección muestra el selector de idioma existente; cambiarlo actualiza el idioma del Admin y utiliza la persistencia existente de `LANGUAGE_KEY`.
- **R2.3** El selector de idioma ya no aparece en el pie de `Sidebar.svelte`. El botón de logout permanece allí y el selector de `AuthLayout` no cambia.
- **R2.4** Se muestra «Admin Theme» como radio con opciones Automatic, Light y Dark; por defecto se usa Automatic (paridad Payload).
- **R2.5** Cambiar el radio aplica el tema inmediatamente en `html[data-theme]` y persiste la preferencia (`automatic`/`light`/`dark`) en la cookie `ADMIN_THEME_KEY` mediante `PUT /api/admin/preferences`.
- **R2.6** Los textos nuevos están traducidos en los idiomas integrados del Admin.

### R3 — Sistema de tema claro/oscuro (paridad Payload)

- **R3.1** `admin.css` define las variables de Payload en `@layer flexicms-default`, incluidas las 12 variables `--diff-*` que faltaban en light mode, y los overrides de `html[data-theme="dark"]` para elevaciones, success/warning/error (inversión de shades excepto el 500), `--theme-bg`, `--theme-text`, `--theme-input-bg`, `--theme-overlay`, `--theme-border-color` y `color-scheme: dark`.
- **R3.2** Los layouts del Admin (`AdminLayout`, `AuthLayout`) y la página `unauthorized` resuelven el tema en SSR desde la cookie explícita (`light`/`dark`) o, en modo automático, desde la cabecera `Sec-CH-Prefers-Color-Scheme`, con fallback `light`; renderizan `data-theme` y `data-theme-preference` en `<html>`.
- **R3.3** Un bootstrap inline aplica `prefers-color-scheme` antes del primer pintado cuando la preferencia es `automatic` y el SSR no recibió hint, y mantiene el tema sincronizado si cambia la preferencia del sistema.
- **R3.4** Las variables propias `--admin-*` de FlexiCMS adaptan sus valores en dark mode para que body, sidebar, cabecera, formularios, listados y controles sigan usando los tokens del tema.
- **R3.5** Al recargar cualquier página del Admin se aplica el tema persistido en cookie (o la preferencia del sistema en modo automático) sin quedar fijado en light.

## Definition of Done

- [x] R1: `/admin/account` muestra con `DocForm` el perfil correspondiente al usuario autenticado, limitado a su propio ID y respetando acceso.
- [x] R2: preferencias después del formulario; idioma movido desde la sidebar; radio de tema persistido en cookie y textos traducidos.
- [x] R3: tema light/dark/automatic operativo en SSR y cliente, variables de Payload completas en `admin.css` y estilos del Admin adaptados.
- [x] Pruebas SSR de cuenta, resolución de tema, endpoint de preferencias, layouts y variables CSS (`test/astro/ssr/admin-account.spec.ts`, `test/astro/ssr/admin-theme.spec.ts`).
- [x] `pnpm --filter @flexicms/core typecheck` y `pnpm --filter @flexicms/astro typecheck` correctos.
- [x] Verificación manual en navegador de `/admin/account` y `/admin/login`: cambio inmediato light/dark/automatic, persistencia tras recarga y seguimiento de `prefers-color-scheme`.

## Fuera de alcance

- Guardar el idioma o el tema como dato de usuario; se mantienen las cookies de preferencia actuales.
- Restringir el tema por configuración (`admin.theme` de Payload).
- Cambiar los permisos o capacidades ofrecidas por el formulario estándar de usuario.
