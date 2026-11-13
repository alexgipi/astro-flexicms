# Plan Drawer de formularios relacionados — FlexiCMS

Brechas frente al contrato de [`spec.md`](spec.md) y enfoque propuesto.

- **Última actualización:** 2026-11-11
- **Estado:** ⚠️ Implementación y pruebas API/SSR completadas; pendiente QA visual/teclado en navegador y prueba E2E específica del fallback `drafts.validate`.

## Estado actual

- `src/components/admin/DocForm.svelte` conserva create/edit standalone y ahora soporta modo embebido: callbacks de operaciones, cierre sin navegación y host de drawers para campos relacionados.
- `src/components/admin/RelationshipField.svelte` abre edit/create en el drawer. `POST /api/admin/relationship-field/options` provee capacidades create/edit para cada target/selección.
- `src/components/admin/JoinField.svelte` ya no muestra `Type` ni enlaces de edición: la primera columna tiene Edit; create/edit/cierre refrescan el Join sin guardar el padre, ignoran respuestas antiguas y conservan los snapshots relacionados más recientes.
- `POST /api/admin/related-form` resuelve metadata/documentos con access y valida el campo propietario, destino permitido, pertenencia a Join, target ID y permisos.
- El prefill de Join sigue usando `buildJoinCreatePrefill`; Drafts crea el hijo a través de la escritura normal y el drawer reabre el ID creado en modo edit.
- Las pruebas `test/fields/joins-test.int.spec.ts`, `test/astro/admin/join-refresh.spec.ts`, `test/astro/ssr/relationship-field-hydration-check.spec.ts` y `scripts/ssr-check-docform.ts` cubren API/SSR y la protección contra refrescos obsoletos. No hay browser conectado para QA visual/teclado ni prueba de UI del fallback `drafts.validate`.

## Brechas frente al contrato

| # | Brecha | Requisitos | Impacto |
|---|---|---|---|
| G1 | Contenedor modal y montaje seguro del formulario completo, sin formularios anidados | FD2 | ✅ Implementado; QA visual/teclado pendiente |
| G2 | Reutilizar `DocForm` sin navegación y cargar metadata/documento target con autorización | FD2–FD3 | ✅ `related-form.ts` y modo embebido |
| G3 | Acciones Edit/create de Relationship conectadas al drawer | FD1, FD4–FD5 | ✅ Callbacks conservan ref y título |
| G4 | Tabla Join sin Type, con Edit y actualización tras create/edit/cierre sin regresiones por respuestas obsoletas | FD1, FD4, FD6 | ✅ `JoinField.svelte`, permisos batch, secuenciación de refrescos y snapshots activos |
| G5 | Bootstrap contextual de draft cuando `versions.drafts` está activo | FD5–FD7 | ✅ Bootstrap estándar; prueba dedicada del fallback `drafts.validate` pendiente |
| G6 | Cobertura de acceso, errores, teclado, responsividad y regresiones | FD3, FD7 | ✅ API/SSR/typecheck/build; falta QA visual/teclado y E2E fallback |

## Enfoque propuesto

1. **Shell y contexto del drawer:** `FormDrawer.svelte` se renderiza como sibling del `<form>`, con diálogo modal, foco y callbacks de cierre locales; no crea forms anidados.
2. **Formulario reutilizable:** `DocForm` embebido reporta create/edit/delete/duplicate al host sin alterar navegación standalone. Draft bootstrap remonta el mismo target con metadata de edit.
3. **Resolución server-first:** `POST /api/admin/related-form` construye meta e inicial con access y valida owner/campo/destino. `buildJoinCreatePrefill` es la autoridad para el prefill Join.
4. **Relationship:** Edit conserva la referencia y refresca el tag; `+` usa el target activo, oculta acciones no autorizadas y selecciona el documento una vez persistido.
5. **Join:** `JoinField.svelte` no renderiza Type; la primera columna incluye Edit. `related-form` valida los hijos del Join y la tabla se relee tras operaciones.
6. **Versions/Drafts:** `DocForm` usa el pipeline normal y `draft: true`; el modo create normal no precrea cuando Drafts no está habilitado. El rechazo por `drafts.validate` conserva create sin ID.
7. **Verificación:** API/SSR/typecheck/build y tests seleccionados pasan. Quedan QA visual/teclado y test E2E específico del fallback `drafts.validate`.

## Dependencias y riesgos

- No filtrar documentos o metadata de colecciones no autorizadas a través de un endpoint nuevo. El cliente no puede escoger una colección destino ajena al `relationTo`/Join configurado.
- El form embebido no debe crear `<form>` dentro del form padre. Drawer anidado y restauración del foco necesitan un dueño claro del estado modal.
- Bootstrap con Drafts puede persistir un documento antes de que el usuario complete el formulario. El cierre no lo elimina; la referencia Relationship local se agrega solo tras bootstrap válido.
- `drafts.validate: true` puede rechazar el create vacío. No se debe desactivar la validación ni insertar directamente al adapter; el formulario debe conservar el modo create para completar campos.
- Autosave/publicación del documento hijo y guardado del documento padre son operaciones separadas. La UI debe evitar mezclarlas o guardar silenciosamente el padre.
- La query del Join puede tener orden/límite y access propios; el refresco no debe insertar una fila optimista fuera de dichos criterios.
- Las opciones existentes `joinTypeLabel`/`disableRowTypes` deben retirarse del render del Join o mantenerse por compatibilidad sin reintroducir la columna `Type`.

## Cierre de implementación y verificación pendiente

- El runtime/API y las comprobaciones automáticas están implementados.
- La fase queda abierta hasta completar QA visual/teclado en navegador y cobertura dedicada del fallback `drafts.validate`.
