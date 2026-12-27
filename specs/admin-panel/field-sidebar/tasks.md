# Tasks Posición de campos en el sidebar del Admin — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-26
- **Estado:** ✅ Implementado y verificado, incluida QA visual responsive en navegador (2026-12-26).

## Fase 1 — Contrato y metadata (AS1, AS2)

- [x] Cambiar `AdminField.position` y `ClientAdminField.position` a `'main' | 'sidebar'` y conservarlo opcional.
- [x] Validar la configuración para aceptar únicamente `'main'` y `'sidebar'` cuando se proporciona el valor.
- [x] Añadir `position?: 'main' | 'sidebar'` a `FormFieldMeta` y copiar el valor en `toNestedFieldMeta`.
- [x] Verificar que la propiedad llega serializable al Admin y que omitirla conserva el comportamiento main (`test/astro/ssr/admin-field-sidebar-test.spec.ts`).

## Fase 2 — Layout de `DocForm` (AS3)

- [x] Particionar visualmente los campos raíz; mantener su orden relativo en cada columna.
- [x] Renderizar sidebar como `<aside>` accesible y omitirlo si no tiene campos renderizables.
- [x] Mover contenedores raíz como unidad; no reubicar descendientes.
- [x] Añadir layout responsive main→sidebar y estilos con tokens `--admin-*`.
- [x] Mantener controles de upload, avisos, acciones y lógica del formulario sin regresiones (`test:ssr`, `test:access` y revisión de `effectiveRoot`).

## Fase 3 — Integridad y verificación (AS4, AS5)

- [x] Tests de config/meta: omitido, `'main'`, `'sidebar'`, valores inválidos y paso a `FormFieldMeta` (`pnpm test:admin-field-sidebar`).
- [x] Tests de render/CSS y compilación SSR: columnas, `<aside>`, orden, contenedor indivisible y breakpoint (`pnpm test:admin-field-sidebar`, `pnpm test:ssr`).
- [x] QA visual en navegador de escritorio y viewport estrecho (2026-12-26: escritorio main x=275 w=833 / aside x=1108 w=417 con Slug y Categories; 640px apilado `main→aside`, grid 625px, sin overflow horizontal; ver `plan.md`).
- [x] Comprobar que submit/validación recorren `effectiveRoot` y que field access no depende de la columna (`pnpm test:ssr`, `pnpm test:access`).
- [x] Typecheck, build y pruebas relevantes del Admin (`pnpm typecheck`, `pnpm build`, pruebas listadas arriba).
