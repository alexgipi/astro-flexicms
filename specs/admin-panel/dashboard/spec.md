# Spec Admin Dashboard — FlexiCMS

- **Referencia:** Admin Panel de Payload (concepto; layout sidebar + cards de entidades).
- **Ámbito:** shell del Admin: layout con sidebar, página de inicio con cards y rutas funcionales mínimas para colecciones y globals.
- **Última actualización:** 2026-12-16
- **Dependencias:** rutas colgadas del documento del Admin; las vistas de listado/edición se refactorizan aquí solo para mantener el comportamiento actual (su espec completa vive en specs posteriores).

## Contexto

Hoy el admin entero vive en `src/components/Dashboard.svelte` (navegación inline por botones, listado + create de colecciones, edición de globals) montado en `src/pages/admin/index.astro`, sin layout propio ni sidebar.

Esta spec define el **shell** sobre el que crecerá el admin: un layout con sidebar (secciones `Collections` y `Globals` colapsables) y una home con cards por entidad. El comportamiento actual de listado/edición se conserva moviéndolo a rutas propias.

## Requisitos

### R1 — Layout del Admin

- **R1.1** `AdminLayout` con cabecera (brand = nombre de `flexicms.config`), sidebar izquierdo y zona principal (`<slot />`).
- **R1.2** Todas las rutas bajo `/admin` usan `AdminLayout`.
- **R1.3** La sidebar recibe del config la lista de colecciones y globals (slug + label).

### R2 — Sidebar

- **R2.1** Sección **Collections** y sección **Globals**, colapsables de forma independiente (acordeón por sección, no excluyente).
- **R2.2** Ambas abiertas por defecto; el estado de colapso se persiste en `localStorage` y se restaura al recargar.
- **R2.3** Cada entrada muestra el `label` (fallback: slug). Item activo destacado según la ruta actual (`/admin/c/[slug]`, `/admin/g/[slug]`).
- **R2.4** Clic en una entrada de colección → `/admin/c/[slug]`; de global → `/admin/g/[slug]`.

### R3 — Home (Dashboard)

- **R3.1** Una card por cada colección y por cada global definido en el config.
- **R3.2** Card = `label` (fallback: slug) + botón "+".
  - Colecciones: el "+" lleva al create (vista de colección). Clic en la card → vista de colección.
  - Globals: el "+" lleva a la edición del global. Clic en la card → edición del global.
- **R3.3** Secciones separadas en el home: bloque **Collections** y bloque **Globals**.
- **R3.4** Grid responsive de cards (auto-fill con ancho mínimo).
- **R3.5** Los recursos con `admin.group` se presentan en secciones propias, tituladas con el grupo localizado y con cards para sus recursos; colecciones y globals con el mismo grupo resuelto comparten sección. Los recursos sin grupo permanecen en las secciones predeterminadas **Collections**/**Globals** y `group: false` no genera una card.

### R4 — Rutas funcionales

- **R4.1** `GET /admin/c/[collection]`: vista de colección que reutiliza el comportamiento actual del `Dashboard.svelte` (listado de docs + formulario de create). Fuente de verdad de listado/edición en una próxima spec.
- **R4.2** `GET /admin/g/[global]`: vista de global que reutiliza la edición actual (formulario con los inputs por tipo de campo).
- **R4.3** Slug inexistente → estado simple de "no encontrado" dentro del `AdminLayout` (sin 404 de página completa).

### R5 — Estilos

- **R5.1** CSS plano + variables en `src/styles/admin.css`: paleta (`--admin-*`), spacing, radios, tipografía.
- **R5.2** Coherente con el código actual (sin Tailwind): bloques `<style>` scopeado + variables compartidas.
- **R5.3** Referencia rápida del tema: fondo claro, sidebar con borde, accent para item activo y botones "+".

### R6 — Responsive mínimo

- **R6.1** En pantallas estrechas el sidebar se colapsa a un botón que abre/cierra la navegación.
- **R6.2** Las cards se apilan verticalmente.
- **R6.3** Con `max-width: 720px` la navegación es un drawer off-canvas: `position: fixed`, fuera del flujo (`translateX(-100%)` cerrado, `translateX(0)` abierto), con backdrop que cierra al pulsar fuera. El contenido no queda desplazado por la altura de la sidebar y el toggle permanece visible y accesible.

## Criterios de aceptación (Definition of Done)

- [x] R1: `AdminLayout` operativo y usado por todas las rutas `/admin`.
- [x] R2: sidebar con `Collections`/`Globals` colapsables, independientes, con persistencia en `localStorage` y item activo.
- [x] R3: home con cards de collections/globals y secciones adicionales por grupo localizado, con "+" funcional y layout responsive.
- [x] R4: `/admin/c/[collection]` y `/admin/g/[global]` funcionales (comportamiento actual conservado) y manejo de slugs inexistentes.
- [x] R5: `admin.css` con variables del tema aplicadas.
- [x] R6: comportamiento responsive mínimo; en móvil la sidebar es un drawer off-canvas con backdrop y el contenido arranca arriba (evidencia: `test/astro/ssr/admin-navigation.spec.ts` y QA en navegador a 390×844 / 720px).
- [x] La edición de globals y el create/listado de colecciones siguen funcionando tras el refactor (sin regresión).

## Desviaciones del contrato

- El home es el "dashboard" del admin (como Payload), pero no muestra conteos de documentos: cada card es label + botón "+". Los conteos quedan fuera de scope.
- Los desplegables del sidebar son por sección (Collections/Globals), no por entrada.
- Las vistas de listado/edición mantienen su comportamiento actual de forma temporal; se rediseñarán en specs posteriores (list view, edit view).
