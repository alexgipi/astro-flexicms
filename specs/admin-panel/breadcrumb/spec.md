# Spec Admin Breadcrumb — FlexiCMS

- **Referencia:** Admin Panel de Payload (migas en el header).
- **Ámbito:** barra de breadcrumb en el header del Admin, presente en todas las rutas `/admin`.
- **Última actualización:** 2026-10-25
- **Dependencias:** `specs/admin-panel/dashboard/`.

## Requisitos

### R1 — Header

- **R1.1** `AdminLayout` acepta `breadcrumbs?: { label; href? }[]`.
- **R1.2** El header renderiza `FlexiCMS` (wordmark, link a `/admin`) seguido de `/` y las migas separadas por `/`.
- **R1.3** El último tramo no es link y lleva `aria-current="page"`; los anteriores son links.
- **R1.4** El último tramo se trunca con ellipsis (`max-width: 24ch`).
- **R1.5** La etiqueta legacy `Admin` se elimina.

### R2 — Trails por ruta

- **R2.1** Dashboard: `FlexiCMS / Dashboard`.
- **R2.2** Lista de colección/global: `… / <label>`.
- **R2.3** Formulario: `… / <label> / <título del documento>`.
- **R2.4** Tabla de versiones: `… / <título> / Versions`.
- **R2.5** Comparación de versiones: `… / <título> / Versions / <fecha truncada>`.

### R3 — Accesibilidad y responsive

- **R3.1** `<nav aria-label="Breadcrumb">`.
- **R3.2** En pantallas < 720px el nav hace scroll horizontal sin romper el header.

## Definition of Done

- [x] R1–R3 implementados.
- [x] `pnpm test:breadcrumb` y `pnpm test:ssr` en verde.
