# Spec Perfil de cuenta del Admin — FlexiCMS

- **Referencia:** página de cuenta y preferencias del Admin de Payload CMS.
- **Ámbito:** ruta `/admin/account`, formulario de perfil del usuario autenticado y preferencias de idioma/tema del Admin.
- **Última actualización:** 2026-11-16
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
- **R2.4** Se muestra «Admin Theme» como radio con opciones Automatic, Light y Dark; Light es el valor inicial.
- **R2.5** El radio de tema es solo una preferencia visual local de la página: no persiste, no modifica el tema aplicado y no afecta a la apariencia global hasta que exista el sistema de temas.
- **R2.6** Los textos nuevos están traducidos en los idiomas integrados del Admin.

## Definition of Done

- [x] R1: `/admin/account` muestra con `DocForm` el perfil correspondiente al usuario autenticado, limitado a su propio ID y respetando acceso.
- [x] R2: las preferencias aparecen después del formulario; idioma movido desde la sidebar; tema radio local sin persistencia; textos traducidos.
- [x] Prueba SSR del contrato de ruta, ubicación del selector, opciones del tema y compilación de `AccountSettings.svelte`.
- [x] `pnpm --filter @flexicms/astro typecheck` correcto.

## Fuera de alcance

- Persistir las preferencias de tema o aplicar un tema al Admin.
- Guardar el idioma como dato de usuario; se mantiene el cookie de preferencia actual.
- Cambiar los permisos o capacidades ofrecidas por el formulario estándar de usuario.
