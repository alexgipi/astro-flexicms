# Tasks Drawer de formularios relacionados — FlexiCMS

Checklist de ejecución. Ver [`plan.md`](plan.md) para brechas/enfoque y [`spec.md`](spec.md) para el contrato.

- **Última actualización:** 2026-10-20
- **Estado:** 📐 Propuesta; pendiente de implementación.

## Fase 1 — Resolución autorizada del formulario (FD3)

- [ ] Definir un servicio/endpoint Admin para metadata y documento inicial, usando el usuario Admin y el pipeline normal de read/access.
- [ ] Validar en servidor owner, `fieldPath`, relación destino/ID y permiso create/edit; no confiar en el target enviado por el cliente.
- [ ] Reutilizar `buildJoinCreatePrefill` y validar el padre/Join configurado para toda creación contextual.
- [ ] Cubrir metadata, lectura, colección no permitida, documento inexistente y access denegado.

## Fase 2 — Drawer y DocForm embebido (FD2)

- [ ] Implementar shell de drawer alineado con las capturas, overlay, cierre y layout responsive.
- [ ] Asegurar semántica de diálogo, focus trap/restauración, Escape y foco inicial.
- [ ] Adaptar `DocForm` para modo embebido con callback de guardado/cierre y sin navegación standalone.
- [ ] Montar el formulario fuera del `<form>` anfitrión; cubrir formularios embebidos/nested drawers sin markup de form anidado.
- [ ] Reutilizar field access, errores inline, toasts, sidebar, Versions/Drafts/Autosave y acciones normales.

## Fase 3 — Relationship (FD1, FD4–FD5)

- [ ] Click en Edit de cada tag abre edit del target/ID correctos, también en relación polimórfica.
- [ ] Editar/guardar actualiza el título del tag sin cambiar el ref ni guardar el formulario padre.
- [ ] `+` abre create de la colección activa, sin nueva pestaña.
- [ ] Sin Drafts: no precrear; al guardar con éxito, incorporar la referencia y cerrar.
- [ ] Con Drafts: bootstrap con `draft: true`, mostrar ID/status Draft y seleccionar la referencia tras bootstrap válido.
- [ ] Cubrir `drafts.validate` que rechaza el bootstrap vacío y el fallback a create sin documento/selección prematuros.
- [ ] Cubrir target sin create access, errores de API, cierre y selección en campos simples/polimórficos.

## Fase 4 — Join (FD1, FD4, FD6)

- [ ] Quitar la columna Type en todas las configuraciones; actualizar metadata/docs para `disableRowTypes` obsoleto.
- [ ] Añadir acción Edit en la primera columna efectiva y abrir el documento de la fila en modo update dentro del drawer.
- [ ] Editar/guardar refresca columnas de la fila sin navegación ni escritura del campo Join.
- [ ] **Nuevo {target}** abre create en el drawer y mantiene el prefill `on` validado por servidor.
- [ ] Con Drafts, crear el primer draft con el prefill en la escritura inicial; sin Drafts, crear solo al guardar.
- [ ] Refrescar Join tras create/edit/Publish exitosos y respetar acceso, orden, filtros, límite y `allowCreate`.
- [ ] Actualizar `specs/fields/join/` y el índice `specs/README.md` al cerrar esta fase.

## Fase 5 — Verificación integrada (FD7)

- [ ] Tests cubren create/edit Relationship, Join, permisos, estado padre, ref simple/polimórfico y respuestas de error.
- [ ] Tests cubren Drafts activo, Versions sin Drafts, `drafts.validate`, relación preseleccionada y estados visibles.
- [ ] QA de capturas, drawer anidado, teclado/foco y viewport estrecho.
- [ ] `pnpm test:ssr`, typecheck y build pasan sin regresiones de create/edit/versions/upload.
- [ ] Actualizar el DoD de `spec.md`, `plan.md`, este checklist y `specs/README.md` al cerrar la fase.
