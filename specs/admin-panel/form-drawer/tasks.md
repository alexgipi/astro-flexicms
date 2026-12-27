# Tasks Drawer de formularios relacionados — FlexiCMS

Checklist de ejecución. Ver [`plan.md`](plan.md) para brechas/enfoque y [`spec.md`](spec.md) para el contrato.

- **Última actualización:** 2026-12-26
- **Estado:** ✅ Implementado y verificado (2026-12-26): pruebas API/SSR, fallback `drafts.validate` y ciclo polimórfico (`form-drawer.int.spec.ts`) y QA visual/teclado en navegador.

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
- [x] Añadir prueba E2E del caso `drafts.validate` que rechaza el bootstrap vacío y del fallback create sin documento/selección prematuros. *Evidencia: `test/astro/integration/form-drawer.int.spec.ts` (Join y Relationship con `drafts.validate: true`: devuelve `mode: 'create'`, sin `initial.id`, sin filas creadas y con prefill del Join; al completar y guardar, el editor lo reabre).*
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
- [x] Añadir tests de `drafts.validate` fallback y ciclo polimórfico completo desde el drawer. *Evidencia: `test/astro/integration/form-drawer.int.spec.ts` (3 tests: fallback Join/Relationship, ciclo polimórfico `labels`/`topics` create/edit y rechazo de target ajeno, bootstrap de draft permisivo).*
- [x] QA de capturas, drawer anidado, teclado/foco y viewport estrecho (2026-12-26 en Chrome real sobre `templates/basic`): Relationship edit abre `role="dialog" aria-modal="true"` con foco en `.fd-close`, `body.overflow=hidden`, 0 forms anidados y `DocForm embedded`; Escape cierra y devuelve foco al trigger; focus trap (último→primer foco en 640px), panel width=640; drawer anidado `Pants`→`Clothing` con 2 paneles y Escape cierra solo el superior; Join variant drawer con badge ID/estado Published y cierre por backdrop; sin errores de consola en la apertura/cierre.
- [x] `pnpm test:relationship`, `pnpm test:join-create-prefill`, `pnpm test:joins`, `pnpm test:ssr`, `pnpm test:versions`, `pnpm typecheck` y `pnpm build` pasan.
- [x] Actualizar el DoD de `spec.md`, `plan.md`, este checklist y `specs/README.md` con implementación y pendientes reales.
