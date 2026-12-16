# Tasks Admin Dashboard — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-16
- **Estado:** Fases 1–6 completas; Dashboard con secciones predeterminadas y agrupadas, sidebar móvil como drawer off-canvas.

## Fase 1 — Layout y estilos (R1, R5)

- [x] `src/styles/admin.css` con variables del tema (`--admin-bg`, `--admin-fg`, `--admin-border`, `--admin-accent`, `--admin-radius-*`, `--admin-space-*`)
- [x] `src/layouts/AdminLayout.astro`: header con brand (`flexicmsConfig.name`) + sidebar + `<slot />`
- [x] `src/pages/admin/index.astro` pasa a usar `AdminLayout`
- [x] Pasa labels (no solo slugs) de collections y globals a los componentes

## Fase 2 — Home con cards (R3)

- [x] `src/components/admin/Dashboard.svelte` (reemplaza/refactor de `Dashboard.svelte`): renderiza solo las cards de home
- [x] Card por colección: `label` + botón "+" → `/admin/c/[slug]`
- [x] Card por global: `label` + botón "+" → `/admin/g/[slug]`
- [x] Bloques separados "Collections" y "Globals"
- [x] Bloques por grupo localizado, compartidos entre cards de colecciones y globals; recursos sin grupo conservan sus bloques predeterminados y `group: false` se omite
- [x] Grid responsive de cards (auto-fill)

## Fase 3 — Sidebar (R2)

- [x] `src/components/admin/Sidebar/Sidebar.svelte` (island `client:load`)
- [x] Secciones "Collections" y "Globals" colapsables independientemente (abiertas por defecto)
- [x] Persistencia del estado de colapso en `localStorage` (clave `flexicms-admin-sidebar`)
- [x] Item activo según `window.location.pathname`
- [x] Enlace por entrada: `/admin/c/[slug]` y `/admin/g/[slug]`

## Fase 4 — Rutas funcionales (R4) — migración sin pérdida

- [x] `src/pages/admin/c/[collection].astro`: listado de docs + formulario de create (comportamiento actual extraído del `Dashboard.svelte` original)
- [x] `src/pages/admin/g/[global].astro`: formulario de edición de global con cast por tipo y `PUT /api/globals/{slug}`
- [x] Slug inexistente → estado "no encontrado" dentro del `AdminLayout`
- [x] Limpieza de los tipos/código antiguo del `Dashboard.svelte`

## Fase 5 — Responsive y verificación (R6, DoD)

- [x] Sidebar colapsable a botón en pantallas estrechas
- [x] Cards apiladas verticalmente en móvil
- [x] Navegación completa: home → colección, home → global, sidebar → cualquier entidad
- [x] El "+" de una colección llega a crear un doc; el de un global abre su edición
- [x] El guardado de globals funciona igual que antes (sin regresión)
- [x] El estado de colapso persiste tras recargar

## Fase 6 — Drawer móvil (R6.3)

- [x] `AdminLayout.astro`: en `≤720px` `.admin-shell-sidebar` pasa a `position: fixed`, `width: min(85vw, 320px)`, `translateX(-100%)` y `.sidebar-nav--open` → `translateX(0)`; el contenido deja de desplazarse 100dvh
- [x] `Sidebar.svelte`: en móvil la nav ocupa el 100% del drawer (sin `border-bottom` de barra apilada), conserva scroll interno y footer abajo
- [x] `SideBarToggle.svelte`: toggle visible y dentro de pantalla en móvil + backdrop que cierra al pulsar fuera; desktop sin backdrop
- [x] `packages/astro/src/lib/admin-nav-shell.ts` unifica el cambio de clases/variables entre toggle y sidebar
- [x] `test/astro/ssr/admin-navigation.spec.ts` cubre drawer, backdrop y sincronización; `pnpm test:ssr` (36 archivos) y `pnpm --dir templates/basic build` en verde
- [x] QA en navegador: 390×844 abierto/cerrado y cierre por backdrop; 720px y 721px sin solapamientos; desktop 1905px sin regresión

## Notas de verificación

- Rutas: `/admin` (home), `/admin/c/posts`, `/admin/g/site_settings`.
- La edición de globals (`boolean`/`datetime`/`relation` como IDs por coma) mantiene el mismo resultado que antes del refactor.
