# Tasks Upload Field — FlexiCMS

Checklist del field referencial. La subida del binario está en `../../upload/tasks.md`.

- **Última actualización:** 2026-12-18
- **Estado:** tipo/config, persistencia/populate y UI Admin implementados con drawers y bulk manager estilo Payload: picker en drawer con semántica de selección conectada (single sin checkboxes/acciones, múltiple con checkboxes, clic selecciona, doble clic deselecciona y sin borrado), Create New/Edit en `FormDrawer`/`DocForm`, bulk upload `hasMany` (`BulkUploadForm`: Add files, sidebar, navegación, `Add file`, `Edit all`, errores/badges por archivo y Save conjunto), drag-and-drop con archivos preseleccionados y tarjeta con preview/editar/quitar; `unique` con `hasMany` se rechaza. La cobertura Local API, HTTP y de componentes está cerrada.

## Fase 1 — Tipo y validación

- [x] Discriminante `upload` y mapping escalar legacy (`image → upload`).
- [x] Añadir `relationTo`, `hasMany`, `minRows`, `maxRows`, `maxDepth`, `filterOptions`, `displayPreview` y `admin.isSortable` al tipo.
- [x] Actualizar config serialization/sanitize/client field.
- [x] Validar que cada destino exista y tenga `upload` habilitado.
- [x] Definir que `unique` no es compatible con `hasMany` y hacer que `validateConfig` rechace esa combinación.

## Fase 2 — Persistencia y populate

- [x] Validar formas single, polymorphic, hasMany y min/max.
- [x] Ajustar casting/DB para formas polimórficas/multi y preservar IDs string en single; PostgreSQL usa `TEXT[]` para upload escalar `hasMany` y `JSONB` para destinos polimórficos.
- [x] Resolver populate por depth con access `read` del documento destino.
- [x] Alinear `filterOptions` entre validation server-side y endpoint/picker, incluyendo campos anidados.

## Fase 3 — Admin

- [x] Implementar dropzone estilo Payload (`Create New` / `Choose from existing` / drag-and-drop) y picker en drawer a la derecha reutilizando `CollectionView` con List/Grid, búsqueda, columnas, paginación y `filterOptions`; checkboxes conectados a la selección del campo en multiple, single sin checkbox ni acciones, sin Duplicate/Delete ni borrado múltiple en el picker, clic selecciona y doble clic deselecciona; tarjeta seleccionada con preview, metadatos, editar y quitar.
- [x] Rediseñar las cards del grid con un menú de acciones (`MoreActionsMenu`) para Duplicate/Delete en la página de listado; en modo picker se ocultan acciones y el checkbox representa la selección.
- [x] `Create New` y `Edit` abren el `FormDrawer` (`fieldType: 'upload'`) reutilizando `DocForm`; `initialFiles` preselecciona archivos arrastrados; al crear se seleccionan los documentos y al guardar se refresca la tarjeta.
- [x] Bulk upload `hasMany` (`BulkUploadForm.svelte`): `Add files` inicial con input múltiple/dropzone, sidebar con cola de archivos (miniatura, nombre, tamaño, quitar), `Add file` en drawer anidado, navegación `1 of N` con flechas, `Edit all` con selección de campos y `Apply Changes`, formulario por archivo con draft propio, filename rename, `Edit Image` (crop) y errores por archivo (fila roja, badge numérico, pill total `N Errors`); `Save` valida todos y no crea ninguno si hay errores; con éxito crea todos y los selecciona en el campo respetando `maxRows`.
- [x] Ocultar `Create New` sin `access.create` y validar `filterOptions` antes de añadir la referencia. La comprobación ocurre después del create; si el documento no cumple el filtro, no se referencia, pero el upload creado permanece.
- [x] Eliminar el modal paralelo y `UploadRequiredField.svelte`: los campos requeridos (incluidos complejos) se editan en el `DocForm` normal de la colección destino; el endpoint conserva `createFields` como contrato HTTP.

## Fase 4 — Verificación

- [x] Script de assertions `validateConfig` para target no existente/no-upload, serialización cliente y tipos SQL Postgres (`TEXT`, `TEXT[]`, `JSONB`).
- [x] Script runtime para casting/validación/populate (incluye denegación de read en populate).
- [x] Ampliar `db:migrate-hasmany-arrays` para convertir columnas `TEXT` heredadas de uploads escalares `hasMany` a `TEXT[]`; las bases existentes afectadas deben ejecutar el comando una vez.
- [x] Tests de integración Local API (`pnpm test:upload-field:local-api`) para persistencia single, polymorphic, hasMany, `filterOptions` por operación y read access del destino.
- [x] Test HTTP del endpoint de opciones (`pnpm test:upload-field:http`): `filterOptions` como `Where` y como función por operación, `createFields`, paginación del drawer, `canCreate` según `access.create`, `displayPreview` del field, `validateSelected`, búsqueda y previews con el objeto ya populado.
- [x] Test HTTP de la subida desde el picker: create del destino con `_payload`, hooks del destino, `access.create` denegado, filtro no elegible y selección automática del documento recién creado.
- [x] Checks estáticos del admin (`test/astro/ssr/upload-field-component-check.spec.ts`): `UploadReferenceField`, `UploadPickerDrawer` y `BulkUploadForm` compilan con `svelte/compiler` sin warnings y verifican el contrato de drawers, `fieldType: 'upload'`, `bulkUpload: hasMany`, `onCreatedMany`, `onunpick`, bulk manager y picker; el flujo visual (picker single/multiple, doble clic, bulk upload, errores, guardado y limpieza) se validó en navegador real.
- [x] Test end-to-end con archivo creado primero por Local API y referenciado después; quitar la referencia no debe borrar el upload.
