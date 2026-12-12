# Tasks Drawer de formularios relacionados — FlexiCMS

Checklist de ejecución. Ver [`plan.md`](plan.md) para brechas/enfoque y [`spec.md`](spec.md) para el contrato.

- **Última actualización:** 2026-11-11
- **Estado:** ⚠️ Implementación y pruebas API/SSR completadas; pendiente QA visual/teclado en navegador y prueba E2E específica del fallback `drafts.validate`.

## Fase 1 — Resolución autorizada del formulario (FD3)

- [x] Definir `POST /api/admin/related-form` para metadata y documento inicial, usando el usuario Admin y el pipeline normal de read/access.
- [x] Validar en servidor owner, `fieldPath`, relación destino/ID y permiso create/edit; no confiar en el target enviado por el cliente.
- [x] Reutilizar `buildJoinCreatePrefill` y validar el padre/Join configurado para toda creación contextual.
- [x] Cubrir metadata, lectura, colección no permitida, documento inexistente y access denegado en `test/fields/joins-test.int.spec.ts`.

## Fase 2 — Drawer y DocForm embebido (FD2)

- [x] Implementar `FormDrawer.svelte` con panel overlay, cierre, foco y layout responsive alineado con las capturas.
- [x] Asegurar diálogo modal, focus trap/restauración, Escape y foco inicial.
- [x] Adaptar `DocForm` para modo embebido con callbacks y sin navegación standalone.
- [x] Montar el drawer como sibling fuera del `<form>` anfitrión, sin markup de form anidado.
- [x] Reutilizar field access, errores inline, toasts, sidebar, Versions/Drafts/Autosave y acciones normales.

## Fase 3 — Relationship (FD1, FD4–FD5)

- [x] Click en Edit de cada tag abre edit del target/ID correctos.
- [x] Editar/guardar actualiza el título del tag sin cambiar el ref ni guardar el formulario padre.
- [x] `+` abre create de la colección activa, sin nueva pestaña.
- [x] Sin Drafts: no precrear; al guardar con éxito, incorporar la referencia y cerrar.
- [x] Con Drafts: bootstrap con `draft: true`, mostrar ID/status Draft y seleccionar la referencia tras bootstrap válido.
- [ ] Añadir prueba E2E del caso `drafts.validate` que rechaza el bootstrap vacío y del fallback create sin documento/selección prematuros.
- [x] Cubrir target no permitido, errores API/contexto y create/edit Relationship en `test/fields/joins-test.int.spec.ts` y `test/astro/ssr/relationship-field-hydration-check.spec.ts`.

## Fase 4 — Join (FD1, FD4, FD6)

- [x] Quitar la columna Type en todas las configuraciones; `disableRowTypes` no vuelve a renderizarla.
- [x] Añadir acción Edit en la primera columna efectiva y abrir el documento de la fila en modo update dentro del drawer.
- [x] Editar/guardar refresca columnas de la fila sin navegación ni escritura del campo Join.
- [x] **Nuevo {target}** abre create en el drawer y mantiene el prefill `on` validado por servidor.
- [x] Con Drafts, crear el primer draft con el prefill en la escritura inicial; sin Drafts, crear solo al guardar.
- [x] Refrescar Join tras create/edit/Publish exitosos y respetar access, orden, filtros, límite y `allowCreate`.
- [x] Al cerrar, refrescar con el último documento conocido; descartar respuestas antiguas y conservar snapshots activos al releer las filas base (`test/astro/admin/join-refresh.spec.ts`).
- [x] Actualizar `specs/fields/join/` y el índice `specs/README.md`.

## Fase 5 — Verificación integrada (FD7)

- [x] Tests cubren API create/edit Relationship, Join, permisos, pertenencia del hijo, relación preseleccionada, draft bootstrap y errores (`test/fields/joins-test.int.spec.ts`).
- [ ] Añadir tests de `drafts.validate` fallback y ciclo polimórfico completo desde el drawer.
- [ ] QA de capturas, drawer anidado, teclado/foco y viewport estrecho; el browser de esta sesión no está conectado.
- [x] `pnpm test:relationship`, `pnpm test:join-create-prefill`, `pnpm test:joins`, `pnpm test:ssr`, `pnpm test:versions`, `pnpm typecheck` y `pnpm build` pasan.
- [x] Actualizar el DoD de `spec.md`, `plan.md`, este checklist y `specs/README.md` con implementación y pendientes reales.
