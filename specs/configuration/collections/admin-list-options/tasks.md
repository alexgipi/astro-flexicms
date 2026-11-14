# Tasks Opciones del listado Admin de colecciones — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-11-13
- **Estado:** implementado y verificado (R1–R3).

## Fase 1 — Tipos y validación (R1, R2, R3)

- [x] Añadir `description` y el tipo `pagination` a `CollectionAdmin`.
- [x] Validar descripción, límites positivos, unicidad y relación entre `defaultLimit` y `limits`.
- [x] Añadir pruebas unitarias para defaults, límites válidos e inválidos.

## Fase 2 — Descripción de colección (R1)

- [x] Resolver `admin.description` con idioma/fallback del Admin.
- [x] Pasar la descripción desde SSR al List View sin importar el config en Svelte.
- [x] Renderizarla debajo del título en tabla y grid; omitir el elemento cuando no exista.
- [x] Probar label localizado, fallback, texto plano y ausencia de descripción.

## Fase 3 — Paginación por colección (R2)

- [x] Crear una resolución común de `defaultLimit` y `limits` efectivos, con defaults actuales.
- [x] Usar el default de la colección para SSR cuando `?limit=` no exista o sea inválido.
- [x] Pasar opciones efectivas al selector `PerPageSelect` y limitar las selecciones a ellas.
- [x] Mantener cambio de tamaño a página 1, actualización de URL, deep-link y recarga de datos.
- [x] Probar dos colecciones con límites diferentes y query params válidos/no permitidos.

## Fase 4 — Verificación y cierre

- [x] Confirmar aislamiento de la paginación Admin respecto de REST/Local API y consultas.
- [x] Ejecutar `pnpm test:admin-list-options`, typechecks de Core/Astro/template y build del template.
- [x] Marcar el DoD de `spec.md` según la evidencia y actualizar el estado en `plan.md`, `tasks.md` y `specs/README.md`.
