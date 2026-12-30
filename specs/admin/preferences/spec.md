# Spec Admin Preferences — Preferencias por usuario del Admin Panel

- **Referencia:** `docs/admin/preferences.mdx` (Payload; guía conceptual adaptada a FlexiCMS, no contrato literal).
- **Ámbito:** almacenamiento por usuario de las preferencias del Admin Panel en la tabla interna `flexicms_preferences` (columnas del listado —estado y orden—, modo de vista, sidebar/nav/chat, idioma de la interfaz, locale de contenido, tema, panel de live-preview y estado colapsado de `array`/`blocks`/`collapsible`), API por clave en Admin (`/api/admin/preferences`) y REST (`/api/flexicms-preferences`), fallback anónimo por cookie para pantallas pre-login y hook cliente para componentes custom del Admin.
- **Última actualización:** 2026-12-30
- **Estado:** 📐 Propuesta — contrato y enfoque definidos; sin implementación.
- **Relacionado:** [`../admin-panel/account/`](../admin-panel/account/) (tema/idioma en Configuración), [`../i18n/`](../i18n/) (preferencia anónima de idioma, R6/R8), [`../admin-panel/collection-list/`](../admin-panel/collection-list/) y [`../configuration/collections/admin-list-options/`](../configuration/collections/admin-list-options/) (columnas), [`../live-preview/`](../live-preview/) (clave del panel), [`../custom-components/`](../custom-components/) (consumidores del hook), [`../rest-api/`](../rest-api/), [`locked-documents/`](locked-documents/) (patrón de tabla interna).

## Contexto y decisiones

La referencia pide preferencias persistentes por usuario: el Admin reconoce al usuario automáticamente desde la autenticación y sus preferencias sobreviven a sesiones y dispositivos. Hoy FlexiCMS persiste las preferencias del Admin en cookies del navegador y en la session de Astro: son device-local, no por usuario, y las de columnas ni siquiera persisten de facto (el template no configura driver de session). Decisiones de esta spec:

1. **Tabla interna `flexicms_preferences`** (patrón `flexicms_locks`/`flexicms_jobs`/`flexicms_sessions`), creada por `ensureSchema` e invisible a las rutas REST por colección y a la navegación del Admin. Es la fuente de verdad para usuarios autenticados y hace las preferencias cross-device.
2. **Identidad como par (`userRelationTo`, `userValue`)** — equivalente de `user.relationTo`/`user.value` de Payload — resuelta automáticamente del usuario de la sesión. Hoy la resolución práctica es la colección admin (como `/api/access`); el par se persiste para soportar otras colecciones de auth en el futuro sin cambio de schema.
3. **API orientada a clave** (`GET`/`PUT`/`DELETE` por `key`), no a ids de documento como la REST de colecciones de Payload: es como el hook de la referencia consume las preferencias y evita la indirección de id. Desviación documentada.
4. **El endpoint Admin actual `/api/admin/preferences`** (solo `PUT`, whitelist de claves) crece a `GET`/`DELETE` y acepta **claves arbitrarias** para componentes custom — el caso de uso central de la referencia; las claves built-in conservan sus sanitizadores.
5. **REST parity** en `/api/flexicms-preferences` (nuevo prefijo reservado) porque la referencia expone preferencias por REST; GraphQL no existe en FlexiCMS.
6. **Hook cliente Svelte** `@flexicms/astro/preferences` (`getPreference`/`setPreference`/`deletePreference`, async) como equivalente de `usePreferences`: el Admin de FlexiCMS es Svelte 5, no React.
7. **Cookies solo como fallback anónimo**: idioma de interfaz y tema siguen funcionando pre-login (parity con `../i18n/` R6/R8); autenticado, el servidor manda y la cookie se mantiene sincronizada best-effort.
8. Sin sesión no hay almacenamiento server-side: el resto de claves requiere autenticación (401).

## Requisitos

### R1 — Almacenamiento (tabla interna)

- **R1.1** `ensureSchema` crea la tabla interna `flexicms_preferences` con `key` (text, index), `userValue` (text, index), `userRelationTo` (text, index) y `value` (json); `id`/`createdAt`/`updatedAt` los aporta el contrato del adapter (`createTable`). Índice único compuesto (`userRelationTo`, `userValue`, `key`).
- **R1.2** Una fila por (usuario, clave): set hace upsert — crea o actualiza `value` refrescando `updatedAt` y preservando `createdAt`.
- **R1.3** `value` acepta cualquier forma serializable a JSON (parity "Can be any data shape") con límite defensivo de tamaño validado server-side (32 KiB).
- **R1.4** Colección interna invisible a `/api/[col]` y a la navegación del Admin; registro de nombres de acceso directo en Mongo (`registerDirectAccessNames`) como `flexicms_jobs`/`flexicms_locks`.

### R2 — Identidad y aislamiento

- **R2.1** El usuario se reconoce automáticamente de la sesión (middleware → `locals.user`); ninguna operación de la API pide usuario explícito (parity con el banner "Payload automatically recognizes the user").
- **R2.2** Se persiste el par `userRelationTo` (slug de la colección de auth) + `userValue` (id del usuario como text).
- **R2.3** Aislamiento owner: toda operación queda scopeada al par del usuario actual; ninguna de las dos superficies permite leer, escribir o borrar preferencias de otro usuario.
- **R2.4** Anónimo (sin sesión): sin persistencia server-side; solo aplica el fallback anónimo de R5.5.

### R3 — API Admin (`/api/admin/preferences`)

- **R3.1** `PUT` con el shape actual `{ key, value }` hace upsert para el usuario autenticado y responde `{ ok: true }`. Sin sesión → `401`, salvo las claves anónimas de R5.5 que siguen escribiendo cookie.
- **R3.2** `GET /api/admin/preferences/[key]` devuelve `{ value }` de la fila del usuario o `404` si no existe.
- **R3.3** `DELETE /api/admin/preferences/[key]` borra la preferencia del usuario actual; idempotente (`{ ok: true }` aunque no existiera).
- **R3.4** Claves arbitrarias para componentes custom: `key` string no vacía ≤ 128 chars (`^[a-zA-Z0-9][a-zA-Z0-9\-_.:]{0,127}$`); la whitelist actual desaparece. Las claves built-in conservan sus sanitizadores (columnas validadas contra los campos de la colección y colección existente, vista `list`/`grid` solo en colecciones upload, idioma/locale habilitados en config, tema `automatic`/`light`/`dark`, shape del sidebar).
- **R3.5** Rutas nuevas inyectadas por `injectApiRoutes` (`packages/astro/src/injector/api.ts`).

### R4 — REST parity (`/api/flexicms-preferences`)

- **R4.1** `GET /api/flexicms-preferences` lista las preferencias del llamador (solo propias; shape find `{ docs, totalDocs, … }` con `key`/`value`/`createdAt`/`updatedAt`).
- **R4.2** `GET/PUT/DELETE /api/flexicms-preferences/[key]` con los mismos semantics que R3.2/R3.1/R3.3 (body `{ value }` en `PUT`); auth obligatoria (401 sin sesión, sin excepciones anónimas).
- **R4.3** `flexicms-preferences` entra en `RESERVED_API_PREFIXES` (`packages/astro/src/middleware.ts`).
- **R4.4** Sin exposición como collection ops de la Local API (patrón de tabla interna; ver Decisiones y límites).

### R5 — Preferencias built-in

- **R5.1** Los casos out-of-the-box de la referencia migran al store server-side para autenticados y dejan de usar la session de Astro: columnas del listado (estado **y orden**, shape `{ visible: string[] }` actual), modo de vista (`list`/`grid`), sidebar (`{ collections, globals, groups }`), `NAV_OPEN_KEY`, `CHAT_OPEN_KEY`, idioma de interfaz, locale de contenido, tema y panel de live-preview por colección.
- **R5.2** El estado colapsado de filas de `array`/`blocks` y de campos `collapsible` persiste por documento+campo (clave con convención `flexicms-admin-collapsed-*`, valor `Record<rowId | path, boolean>`), se restaura al reabrir el documento desde cualquier dispositivo y no se rompe en documentos nuevos sin guardar.
- **R5.3** SSR lee del store server-side para el render inicial (sin flicker ni hidratación parcial): una única consulta resuelve todas las claves que necesita la vista (listado: columnas+vista; layout: idioma/locale/tema; edición: collapsed/live-preview).
- **R5.4** Las escrituras built-in actualizan el store server-side; solo las claves anónimas (R5.5) mantienen además la cookie sincronizada.
- **R5.5** Fallback anónimo: `LANGUAGE_KEY` y `ADMIN_THEME_KEY` siguen persistiendo en cookie httpOnly sin sesión (parity `../i18n/` R6/R8: selector en login/forgot). Autenticado, el server manda y la cookie se refresca best-effort para la próxima visita anónima.
- **R5.6** Migración best-effort: en el primer uso autenticado, un valor de cookie built-in existente siembra el store cuando todavía no hay fila (los usuarios no pierden su configuración actual al actualizar).

### R6 — Hook cliente (equivalente `usePreferences`)

- **R6.1** Módulo cliente exportado como `@flexicms/astro/preferences`: `getPreference(key): Promise<unknown | null>`, `setPreference(key, value): Promise<void>`, `deletePreference(key): Promise<void>` — async y sin hook React; usable desde islas built-in y componentes custom del Admin (el paquete ya es dependencia del proyecto, el import map lo resuelve).
- **R6.2** Las islas built-in dejan los `fetch('/api/admin/preferences', …)` ad-hoc y consumen el módulo: `Sidebar`, `SideBarToggle`, `ChatToggle`, `AccountSettings`, `CollectionView`, `DocForm`, `svelte-i18n.svelte.ts` y `svelte-locale.svelte.ts`.
- **R6.3** `setPreference`/`deletePreference` notifican a suscriptores del mismo tab (pub/sub a nivel de módulo) para reaccionar sin reload; el idioma sigue usando `admin-i18n-sync.ts`.

### R7 — Docs e i18n

- **R7.1** Doc de usuario `docs-flexicms/admin/preferences.md` espejo de la referencia adaptada: use cases, shape de la tabla interna, APIs y ejemplo del hook en Svelte (equivalente del `ColorPicker` con `last-used-colors`).
- **R7.2** Cualquier string nuevo del Admin en el catálogo `en`/`es`/`ca`/`fr` de `@flexicms/translations`.

### R8 — Verificación

- **R8.1** Unit del store: upsert preserva `createdAt`, unicidad (usuario, clave), validación de clave/valor y sanitizers.
- **R8.2** Integración (`test/core/integration/preferences.int.spec.ts`): aislamiento con dos usuarios, upsert/get/delete, 401 anónimo (y claves anónimas aceptadas), REST parity y seed desde cookie.
- **R8.3** SSR spec: render inicial con columnas (estado+orden) y tema/idioma leídos del store; collapsed restaurado en `DocForm`; el template (sin session driver) ya persiste columnas.
- **R8.4** Script `pnpm test:preferences`, typechecks de core/astro, build de `templates/basic`, y `specs/README.md` + `plan.md`/`tasks.md` actualizados en el mismo commit.

## Definition of Done

- [ ] R1: tabla interna `flexicms_preferences` con índice único por (usuario, clave), upsert con `createdAt` preservado, `value` JSON con límite de 32 KiB y colección interna invisible. Evidencia: `packages/core/src/preferences/`, `test/core/unit/preferences*.unit.spec.ts`.
- [ ] R2: identidad automática por sesión con par (`userRelationTo`, `userValue`) y aislamiento owner verificado con dos usuarios. Evidencia: `test/core/integration/preferences.int.spec.ts`.
- [ ] R3: `/api/admin/preferences` con `GET`/`PUT`/`DELETE`, claves arbitrarias (sin whitelist) y sanitizers built-in; `401` anónimo salvo claves anónimas. Evidencia: `packages/astro/src/pages/api/admin/preferences*.ts`.
- [ ] R4: `/api/flexicms-preferences[/key]` con prefijo reservado y mismos semantics que el endpoint Admin. Evidencia: `packages/astro/src/pages/api/flexicms-preferences/`, `packages/astro/src/middleware.ts`.
- [ ] R5: built-ins persistidos en el store server-side con SSR de una consulta y sin flicker, fallback anónimo de idioma/tema, seed desde cookie y collapsed de `array`/`blocks`/`collapsible` persistente por documento. Evidencia: `packages/astro/src/pages/admin/**`, `packages/astro/src/components/admin/**`, specs SSR de R8.3.
- [ ] R6: `@flexicms/astro/preferences` exportado, consumido por las islas built-in y documentado para componentes custom. Evidencia: `packages/astro/src/preferences-client.ts` (o equivalente), refactor de los call sites de R6.2.
- [ ] R7: `docs-flexicms/admin/preferences.md` publicado y catálogos en los cuatro idiomas. Evidencia: `docs-flexicms/admin/`, `packages/translations/src/languages/`.
- [ ] R8: `pnpm test:preferences`, typecheck de core/astro, `pnpm --dir templates/basic build` en verde y specs actualizadas en el mismo commit.

## Decisiones y límites

- API por clave, no por id de documento (desviación de la REST de colecciones de Payload `/api/payload-preferences/{id}`); documentada en `docs-flexicms/admin/preferences.md`.
- Sin GraphQL (no existe en FlexiCMS) y sin exposición como collection ops de la Local API: las preferencias siguen el patrón de tabla interna (locks/jobs) y el código de servidor consume el módulo del store directamente; abrir `flexicms.preferences.*` tipado queda como opción futura.
- El borrado de un usuario no arrastra sus preferencias: las filas huérfanas son inofensivas (nunca matchean un par vivo) y la limpieza es manual.
- La identidad se resuelve contra la colección admin (como `/api/access`); `userRelationTo` se persiste para abrir multi-colección de auth sin cambio de schema.
- Límites defensivos propios: 32 KiB por `value` y 128 chars por `key` (Payload no define límites).
- Las cookies dejan de ser el almacenamiento primario: quedan como fallback anónimo (R5.5) y como semilla de migración (R5.6).
