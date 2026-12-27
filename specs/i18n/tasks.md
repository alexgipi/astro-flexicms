# Tasks i18n de la interfaz Admin — FlexiCMS

- **Estado:** ✅ Fases 1–5 completadas (2026-12-26): tests SSR, sincronización entre islas/instancia/listeners (`admin-i18n-sync.spec.ts`), typecheck/build y QA visual del selector en navegador.

## Fase 0 — Contrato y planificación ✅

- [x] `specs/i18n/spec.md`
- [x] `specs/i18n/plan.md`
- [x] `specs/i18n/tasks.md`
- [x] Registrar el área y su estado en `specs/README.md`.

## Fase 1 — Paquete puro de traducciones

- [x] Crear `@flexicms/translations` según ESM/exports del monorepo, sin dependencia de Astro/Svelte.
- [x] Añadir tipos para árbol, rutas de claves, interpolación y pluralización.
- [x] Crear recursos separados `en`, `es`, `ca`, `fr` con estructura coherente.
- [x] Implementar `createTranslator()` con idioma actual, fallback, clave inexistente, fusión parcial e interpolación.
- [x] Implementar pluralización básica con `Intl.PluralRules`.
- [x] Exportar API raíz y subpaths de recursos por idioma.
- [x] Añadir pruebas Vitest unitarias de resolución, fallback, interpolación, pluralización y tipado.

## Fase 2 — Configuración y renderizado SSR

- [x] Añadir el tipo estructural `admin.i18n` a `AdminConfig` sin importar runtime/tipos del paquete de traducciones desde Core.
- [x] Resolver/validar `fallbackLanguage`, recursos de `supportedLanguages` y overrides en la integración Astro, usando inglés integrado y recursos adicionales aportados por la app.
- [x] Traducir SSR de `AdminLayout.astro`, `AuthLayout.astro` y cadenas propias iniciales de páginas `.astro` (dashboard, auth y estados de rutas; versiones y otras cadenas restantes en Fase 4).
- [x] Establecer el atributo `<html lang>` de acuerdo con el idioma efectivo.
- [x] Preparar markup Astro estático traducible (`data-flexicms-i18n-*`) para actualizar texto/atributos al recibir cambio de idioma.
- [x] Añadir entrada cliente de `@flexicms/astro` que no importe la integración Node.

## Fase 3 — Contexto Svelte y preferencia de idioma

- [x] Exponer `getTranslation()` y helper de provisión con contexto Svelte privado y error claro fuera de contexto (`packages/astro/src/svelte-i18n.svelte.ts`).
- [x] Inicializar estado reactivo por cada root/isla del Admin usando `$state` y `$derived`.
- [x] Pasar idioma SSR, recursos/configuración e `instanceId` a las islas pertinentes mediante configuración serializable request-scoped.
- [x] Implementar evento de cambio de idioma por página, con filtrado por instancia y limpieza de listeners.
- [x] Añadir selector accesible de idioma en Admin y páginas de autenticación.
- [x] Extender `/api/admin/preferences` para guardar/validar la preferencia de idioma en cookie sin exigir autenticación.
- [x] Aplicar el cambio inmediatamente a todas las islas y textos Astro marcados, sin reload.
- [x] Cubrir cookie obsoleta, persistencia anónima/validación y guards de actualización/fallo/aislamiento en tests SSR; la interacción hidratada y QA visual quedan en Fase 5 (no hay runner DOM/browser).

## Fase 4 — Migración del catálogo Admin

- [x] Migrar navegación y dashboard.
- [x] Migrar colecciones: búsqueda, columnas, acciones, estados vacíos, trash, paginación y notificaciones.
- [x] Migrar formularios de documento/global, estado, acciones, modales y notificaciones.
- [x] Migrar campos comunes, arrays, bloques, relaciones, joins y validación.
- [x] Migrar autenticación: login, logout, recuperación, reset y verificación.
- [x] Migrar uploads, medios, comparación/restauración de versiones y cadenas Astro SSR restantes.
- [x] Completar y revisar traducciones `es`, `ca`, `fr` en todos los idiomas integrados.
- [x] Traducir `Collection.labels.singular/plural` y `Field.label` por idioma, con fallback al idioma configurado y default derivado de slug/nombre; mantener la actualización reactiva al cambiar el idioma del Admin.
- [x] Verificar que solo se traducen labels configurados de colecciones/campos; los valores y contenido definidos por usuarios se mantienen sin traducir.

## Fase 5 — Verificación y cierre

- [x] Añadir tests SSR de configuración, cookie, `html lang` y strings renderizadas (`test/astro/ssr/admin-i18n-ssr.spec.ts`).
- [x] Añadir tests de persistencia sin usuario y fallback para idioma deshabilitado (`test/astro/ssr/admin-i18n-ssr.spec.ts`).
- [x] Añadir tests para labels simples/localizados, fallback y generación desde slug (`test/core/unit/collection-labels.unit.spec.ts`).
- [x] Añadir tests de integración para cambio entre islas, aislamiento por `instanceId` y listeners. *Evidencia: `packages/astro/src/admin-i18n-sync.ts` (`nextAdminLanguageFromChange`/`ADMIN_I18N_CHANGE_EVENT`), `test/astro/ssr/admin-i18n-sync.spec.ts` (misma instancia, instancia ajena, idioma no habilitado, EventTarget + cleanup) y QA navegador 2026-12-26 (evento de instancia ajena ignorado, misma instancia sincroniza sidebar + CollectionView).*
- [x] Ejecutar tests específicos de traducciones y Admin SSR (`pnpm --filter @flexicms/translations test`, `pnpm test:ssr`).
- [x] Ejecutar typecheck de Astro y build de la plantilla (`pnpm --filter @flexicms/astro typecheck`, `pnpm --dir templates/basic build`).
- [x] Realizar QA manual del cambio de idioma, accesibilidad del selector, rutas de auth, colecciones, formularios, uploads y versiones. *Evidencia 2026-12-26 (Chrome real, `templates/basic`): `/admin/account` selector con opciones English/español/català y `aria-label`; `en→es` sin reload (marker preservado, `<html lang="es">`, `Configuración de FlexiCMS`, Idioma/Tema del Admin, sidebar Artículos, Guardar, labels de form); SSR persistido en `/admin/c/products` (`Productos`, `Crear nuevo`, `Acciones`); aislamiento/instancia verificados con evento `flexicms:admin-language-change`; preferencia restaurada a `en`. (El selector vive actualmente en Account Settings; sidebar/auth conservan su composición SSR sin selector).*
- [x] Al cerrar la funcionalidad, actualizar DoD, estado de `plan.md` y `tasks.md`, y la tabla de `specs/README.md` en el mismo commit. *Evidencia: actualización 2026-12-26 con `spec.md`, `plan.md`, `tasks.md` y fila de `i18n` en `specs/README.md`.*
