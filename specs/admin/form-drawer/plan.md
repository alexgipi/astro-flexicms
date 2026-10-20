# Plan Drawer de formularios relacionados — FlexiCMS

Brechas frente al contrato de [`spec.md`](spec.md) y enfoque propuesto.

- **Última actualización:** 2026-10-20
- **Estado:** 📐 Propuesta; pendiente de implementación.

## Estado actual

- `src/components/admin/DocForm.svelte` implementa los formularios standalone y las acciones de Versions/Drafts, pero está acoplado a la página (encabezado/enlace de vuelta y navegación tras create) y no expone el contrato de formulario embebido solicitado.
- `src/components/admin/RelationshipField.svelte` abre edit y create en pestañas nuevas. Ya conoce el ID y la colección de cada selección, incluida la forma polimórfica.
- `src/components/admin/JoinField.svelte` muestra `Type` como primera columna predeterminada, enlaces al documento y una ruta standalone para crear. No ofrece edición ni refresco de la tabla desde el formulario anfitrión.
- `src/lib/admin/form-meta.ts` y `buildFormMeta` resuelven metadata y permisos de formularios para las páginas SSR existentes. No se encontró un endpoint de metadata para abrir dinámicamente otro formulario desde un island.
- El contexto de creación del Join ya se valida server-side en `src/pages/admin/c/[collection]/create.astro` mediante `buildJoinCreatePrefill`; la versión Drawer debe reutilizar esa autoridad y no confiar en parámetros del cliente.
- Versions/Drafts y el bootstrap normal desde el Admin ya están implementados; la semántica contextual del drawer debe seguir `specs/versions/spec.md` sin cambiar el flujo standalone.

## Brechas frente al contrato

| # | Brecha | Requisitos | Impacto |
|---|---|---|---|
| G1 | Contenedor modal y montaje seguro del formulario completo, sin formularios anidados | FD2 | UX común y accesible; debe coexistir con el form anfitrión |
| G2 | Reutilizar `DocForm` sin navegación y cargar metadata/documento target con autorización | FD2–FD3 | Evita duplicar campos, permisos y acciones Versions |
| G3 | Acciones Edit/create de Relationship conectadas al drawer | FD1, FD4–FD5 | Requiere conservar referencias y actualizar el título tras editar |
| G4 | Tabla Join sin Type, con Edit y actualización tras create/edit | FD1, FD4, FD6 | Cambia tabla Admin actual y necesita refresco inline seguro |
| G5 | Bootstrap contextual de draft cuando `versions.drafts` está activo | FD5–FD7 | Debe reconciliar `drafts.validate`, selección, prefill y acciones estándar |
| G6 | Cobertura de acceso, errores, teclado, responsividad y regresiones | FD3, FD7 | Las pruebas actuales de campos no cubren el ciclo del drawer |

## Enfoque propuesto

1. **Shell y contexto del drawer:** crear una capa compartida para abrir/cerrar formularios relacionados. Montarla fuera del `<form>` anfitrión (o usar composición válida equivalente), con gestión modal de foco y soporte para formularios relacionados anidados.
2. **Formulario reutilizable:** extraer de `DocForm` una variante embebida que reciba la misma metadata, documento inicial, permisos y configuración Versions/Drafts. Las acciones de guardado devuelven el documento al host en vez de navegar; el modo standalone conserva su navegación actual.
3. **Resolución server-first:** añadir un endpoint Admin autenticado o servicio equivalente para resolver metadata e inicial del formulario. El servidor recibe el owner/campo como contexto, verifica que la colección e ID destino son válidos para ese campo y aplica create/read/update access. Reutilizar el prefill Join server-side existente.
4. **Relationship:** conectar los iconos de tag y `+` con operaciones edit/create; actualizar solo el título del tag al editar y añadir la nueva referencia al draft local después de un create exitoso. En polimórficas usar el target de la referencia/selector activo.
5. **Join:** eliminar `Type`, sustituir la navegación del primer dato por la acción Edit, y abrir el create contextual desde el botón existente. Refrescar el valor virtual del Join después de operaciones exitosas sin guardar el padre.
6. **Versions/Drafts:** cuando Drafts está habilitado, bootstrap del documento con el pipeline normal y `draft: true`; abrir el mismo registro en modo edit. Si `drafts.validate` bloquea el bootstrap vacío, permanecer en create con los errores normales. Versions sin Drafts usa create ordinario sin precrear documento.
7. **Verificación:** cubrir endpoints/servicios y componentes con permisos, contextos simples/polimórficos, create/edit, Join prefill/refresh, bootstrap draft, errores y accesibilidad; terminar con QA visual de las capturas y los breakpoints.

## Dependencias y riesgos

- No filtrar documentos o metadata de colecciones no autorizadas a través de un endpoint nuevo. El cliente no puede escoger una colección destino ajena al `relationTo`/Join configurado.
- El form embebido no debe crear `<form>` dentro del form padre. Drawer anidado y restauración del foco necesitan un dueño claro del estado modal.
- Bootstrap con Drafts puede persistir un documento antes de que el usuario complete el formulario. El cierre no lo elimina; la referencia Relationship local se agrega solo tras bootstrap válido.
- `drafts.validate: true` puede rechazar el create vacío. No se debe desactivar la validación ni insertar directamente al adapter; el formulario debe conservar el modo create para completar campos.
- Autosave/publicación del documento hijo y guardado del documento padre son operaciones separadas. La UI debe evitar mezclarlas o guardar silenciosamente el padre.
- La query del Join puede tener orden/límite y access propios; el refresco no debe insertar una fila optimista fuera de dichos criterios.
- Las opciones existentes `joinTypeLabel`/`disableRowTypes` deben retirarse del render del Join o mantenerse por compatibilidad sin reintroducir la columna `Type`.

## Orden sugerido

1. F1 — Contrato de datos/autorización para formularios embebidos.
2. F2 — Drawer accesible y composición reusable de `DocForm`.
3. F3 — Edición y creación desde Relationship.
4. F4 — Tabla Join sin Type, edición y creación/refresh contextual.
5. F5 — Versions/Drafts, validación, errores y accesibilidad de flujos completos.
6. F6 — Verificación visual, typecheck/build y upkeep de las specs relacionadas.
