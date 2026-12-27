# Plan i18n de la interfaz Admin — FlexiCMS

- **Última actualización:** 2026-12-26
- **Estado:** ✅ Fases 1–5 completadas (2026-12-26): tests SSR, sincronización entre islas/instancia/listeners (`admin-i18n-sync.spec.ts`), typecheck/build y QA visual del selector en navegador.
- **Referencia:** `spec.md`.
- **Depende de:** `@flexicms/core` (`FlexiCmsConfig`/`AdminConfig`), `@flexicms/astro` (rutas, layouts, preferencias y Svelte) y la suite Vitest.

## Estado actual

- El workspace incluye `packages/*` y `test` (`pnpm-workspace.yaml`). `@flexicms/core` declara `AdminConfig` y `defineConfig()` en `packages/core/src/flexi/types.ts` y `packages/core/src/flexi/index.ts`; `admin.i18n` es un tipo estructural sin dependencia de traducciones.
- `@flexicms/astro` registra rutas y middleware (`packages/astro/src/index.ts`, `packages/astro/src/injector/admin.ts`). La raíz de integración importa `node:fs`; `package.json` exporta `./i18n` y la entrada separada `./client`.
- `packages/astro/src/layouts/AdminLayout.astro` monta `Sidebar.svelte`, y las páginas Astro montan por separado los componentes de página con `client:load`. `AuthLayout.astro` y los formularios de auth constituyen otra rama.
- El panel está en `packages/astro/src/components/admin/`; usa Svelte 5 (`$state`, `$derived`, `$props`). Hay contextos para formularios/campos, pero Svelte context no pasa entre roots/islas.
- `/api/admin/preferences` (`packages/astro/src/pages/api/admin/preferences.ts`) ya persiste preferencias de sidebar en cookie y otras preferencias de colección en sesión. `LANGUAGE_KEY` ya está definido; su persistencia y validación HTTP siguen pendientes.
- `packages/astro/package.json` y `packages/core/package.json` publican exports desde `src`; `@flexicms/translations` ya existe como paquete ESM puro en `packages/translations/`, con recursos importables por idioma y sin build de bundles.
- Vitest vive en `test/vitest.config.ts`, con proyectos `unit`, `int` y `ssr`; no se ve un proyecto DOM/browser para interacción hidratada.
- `specs/README.md` identifica i18n/localización como brecha transversal para APIs y contenido. Esta nueva spec delimita la interfaz Admin y no satisface esos contratos.

## Brechas frente al contrato

1. **Resuelto en Fase 1:** recursos tipados `en`/`es`/`ca`/`fr`, `createTranslator()`, fallback, overrides profundos, interpolación y pluralización. Evidencia: `packages/translations/src/` y sus tests Vitest.
2. **Resuelto en Fase 2:** `admin.i18n` está tipado en Core; Astro usa inglés integrado como fallback y valida los recursos explícitos de `supportedLanguages` y los overrides (`packages/astro/src/i18n.ts`).
3. **Resuelto en Fases 2 y 4:** layouts, dashboard, auth, estados iniciales y cadenas Admin restantes se traducen en SSR/Svelte; el markup propio usa `data-flexicms-i18n-*`.
4. **Resuelto en Fase 2:** existe `@flexicms/astro/client`, separado de la raíz Node (`packages/astro/package.json`).
5. **Resuelto en Fase 3:** cada isla Svelte recibe configuración serializable por request, crea contexto aislado y sincroniza cambios por evento filtrado por `instanceId`.
6. **Resuelto en Fase 3:** el selector está disponible en Admin y auth; `/api/admin/preferences` valida y persiste el idioma en cookie anónima.
7. **Completado — Fase 3/Fase 5 (2026-12-26):** tests SSR cubren cookie obsoleta, fallback, configuración aislada y validación/persistencia anónima (`test/astro/ssr/admin-i18n-ssr.spec.ts`); la sincronización entre islas, aislamiento por `instanceId` y limpieza de listeners se cubre con el helper puro `admin-i18n-sync.ts` y `test/astro/ssr/admin-i18n-sync.spec.ts`; QA manual/visual en navegador completada el 2026-12-26 (selector en `/admin/account`, cambio sin reload, `html lang`, SSR persistido y evento de instancia ajena ignorado).
8. **Labels configurados:** `Collection.labels.singular/plural` y `Field.label` admiten strings o mapas por idioma; el Admin resuelve idioma activo → fallback configurado → default derivado de slug/nombre y conserva los mapas serializados para el cambio de idioma. Evidencia: `packages/core/src/flexi/labels.ts`, `packages/core/src/flexi/client-field.ts` y componentes Admin.

## Enfoque y progreso

1. **Completado — Fase 1:** `@flexicms/translations` como paquete ESM puro con recursos separados, claves inferidas del inglés, `createTranslator()` sin dependencias externas y pruebas. Verificación: `pnpm --filter @flexicms/translations test` y `pnpm --filter @flexicms/translations typecheck`.
2. **Completado — Fase 2:** Core mantiene solo tipos estructurales; Astro usa `fallbackLanguage: 'en'`, valida el mapa de recursos habilitados aportado por la app, resuelve SSR por cookie/fallback y traduce layouts, páginas auth/dashboard y estados iniciales de rutas. Evidencia: `packages/astro/src/i18n.ts`, layouts/páginas Astro y `test/astro/ssr/admin-i18n-ssr.spec.ts`.
3. **Completado — Fase 3:** `getTranslation()`/`provideTranslation()` implementan contexto privado Svelte 5, estado por root y sincronización por evento de documento filtrado por `instanceId`; el markup Astro marcado y `html lang` se actualizan sin reload. Evidencia: `packages/astro/src/svelte-i18n.svelte.ts`, componentes raíz Svelte y `test/astro/ssr/admin-i18n-ssr.spec.ts`.
4. **Completado — Fase 3:** `/api/admin/preferences` valida y guarda el idioma como cookie anónima; selector presente en layouts Admin/auth.
5. **Completado — Fase 4:** catálogo ampliado y migración de navegación, colecciones, formularios, campos, auth, uploads, drawers, versiones y SSR restante. Los labels configurados de colecciones/campos se localizan desde `admin.i18n` sin traducir datos ni valores. Evidencia: `packages/astro/src/components/admin/`, `packages/astro/src/pages/admin/`, `packages/core/src/flexi/labels.ts` y `packages/translations/src/languages/`.
6. **Fase 5 completada (2026-12-26):** el test i18n SSR (7 tests), traducciones (8 tests), `pnpm test:ssr`, `test/astro/ssr/admin-i18n-sync.spec.ts`, typecheck Astro y build de `templates/basic` pasan. QA manual/visual realizada en navegador real (ver `tasks.md`); no se añadió infraestructura browser al test stack.

## Referencias y decisiones

- **Astro UI strings:** usar diccionarios y fallback de la [receta de traducción de UI](https://docs.astro.build/en/recipes/i18n/#translate-ui-strings). No usar su routing porque el Admin no requiere rutas localizadas.
- **Astro routing:** la [guía de i18n de Astro](https://docs.astro.build/en/guides/internationalization/) es sobre URL, middleware y detección de locales; no configurar `astro:i18n` para traducir etiquetas.
- **Payload translations:** aprovechar la separación de recursos, las claves tipadas y el patrón de fallback/interpolación de [`packages/translations`](https://github.com/payloadcms/payload/tree/3.x/packages/translations). No copiar la API React, provider, namespaces ni dependencias de fecha.
- **Contexto Svelte:** el contexto fluye únicamente por el árbol Svelte; cada isla requiere una raíz/proveedor local. La sincronización entre raíces es una señal de cambio con estado reactivo independiente en cada una.
- **Persistencia:** cookie a través de la ruta preferences existente es preferible a `localStorage`, porque Astro puede seleccionar el idioma en SSR y no requiere usuario. La sesión puede seguir siendo opcional para preferencias de otros tipos.
- **Core:** al ser Core propietario de `AdminConfig`, necesita tipar la propiedad estructural; no debe depender del paquete translations ni traducir errores/configuración.
- **Exports:** `@flexicms/astro/client` (o subpath equivalente) separa helpers Svelte del entrypoint Node `packages/astro/src/index.ts`.

## Riesgos y decisiones pendientes de implementación

- **Varias islas:** todas las raíces de una respuesta reciben el mismo `instanceId` desde `Astro.locals`; la sincronización está cubierta por `admin-i18n-sync.ts` + `admin-i18n-sync.spec.ts` y QA manual en navegador (2026-12-26); no se añadió runner DOM/browser al test stack.
- **Markup Astro estático:** el SSR ya emite claves/variables/atributos en `data-flexicms-i18n-*`; la Fase 3 debe actualizar solo esos nodos y atributos, sin modificar texto del usuario.
- **Cookie rechazada/fallo de persistencia:** el cambio actual debe seguir aplicándose localmente; la próxima navegación resolverá cookie válida o `fallbackLanguage`.
- **Extensiones tipadas:** las traducciones de consumidor pueden contener namespaces adicionales. Las claves integradas deben inferirse desde inglés; los consumidores tipan explícitamente sus propias claves al usarlas en componentes custom.
- **Pluralización:** utilizar `Intl.PluralRules`; cubrir con tests las variantes definidas y el fallback a `other`, evitando implementar reglas lingüísticas propias.
- **Baja o renombre de un idioma:** una cookie que ya no aparezca en `supportedLanguages` no debe romper SSR; se ignora y se usa `fallbackLanguage`.
- **Alcance transversal:** no confundir esta spec con soporte de `locale` de REST/Local API o localized fields. Mantener ese trabajo en sus contratos de API/contenido.
