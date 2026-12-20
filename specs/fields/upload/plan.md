# Plan Upload Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`).

- **Última actualización:** 2026-12-18
- **Estado:** tipo/config, persistencia, populate, UI Admin y verificación implementados. La UI sigue el estilo Payload (dropzone Create New / Choose from existing / drag-and-drop, tarjeta seleccionada con preview/edit/quitar), reutiliza `FormDrawer`/`DocForm` para create/edit, `BulkUploadForm` para create múltiple en `hasMany` (Add files, sidebar, navegación, `Add file`, `Edit all`, errores/badges por archivo y guardado conjunto) y `CollectionView` en drawer para Choose from existing (single sin checkboxes/acciones; múltiple con checkboxes conectados a la selección, clic selecciona, doble clic deselecciona y sin borrado); `unique` con `hasMany` se rechaza durante la validación de config. No quedan pendientes en este scope.
- **Prerrequisitos:** core de uploads (`../../upload/spec.md`) y contrato Local API (`../../local-api/spec.md`).

## Estado actual

- `UploadFieldType` declara `relationTo`, `hasMany`, `minRows`, `maxRows`, `maxDepth`, `filterOptions`, `displayPreview` y las opciones Admin; la config cliente se serializa/sanitiza.
- `validateConfig` comprueba que los destinos existan y tengan uploads habilitados.
- Persistencia/casting y validación soportan referencias simples, polimórficas y `hasMany`; populate respeta depth y `access.read`.
- El endpoint de opciones aplica access y `filterOptions` y soporta paginación para el drawer picker. El Admin permite selección existente (drawer con listado/grid de `CollectionView`), single/multi, orden, límites, preview, drag-and-drop y Create New/Edit en `FormDrawer` reutilizando `DocForm`.
- El preview del valor actual consulta primero el objeto que ya viene populado (`initialValue`/`value`), y solo hidrata referencias que contienen ID. La consulta de opciones de la galería no debe bloquear el render de ese objeto.
- `Create New` y `Edit` abren el `FormDrawer` (`fieldType: 'upload'`) con el `DocForm` normal de la colección destino; si se arrastra un archivo al dropzone, el create lo recibe preseleccionado (`initialFiles`). En `hasMany`, `Create New` abre `Add files` y luego el `BulkUploadForm` con cola de archivos, navegación, `Add file`, `Edit all`, drafts independientes por archivo, errores por archivo (fila roja + badge + pill total) y `Save` conjunto que no crea nada si algún formulario es inválido. Crear reutiliza el pipeline normal de create, access, hooks, validación y storage; si el upload creado no supera `filterOptions`, queda sin referencia en el field, pero el documento/archivo creado no se revierte. `Choose from existing` abre un drawer con `CollectionView` en modo picker (`pickerMultiple` según `hasMany`): sin acciones de borrado, checkboxes conectados a la selección, clic selecciona y doble clic deselecciona.
- Existen `test/core/unit/upload-field-config.unit.spec.ts`, `test/core/unit/upload-field-runtime.unit.spec.ts` y `test/astro/ssr/upload-field-component-check.spec.ts` para config/serialización, runtime y contrato estático del admin.
- `test/core/integration/upload-field-local-api.int.spec.ts` cubre el pipeline Local API con una `MemoryDatabase` y storage temporal: formas single/polimórfica/`hasMany`, `minRows`/`maxRows`, `filterOptions` por operación, lectura denegada del destino, `update` por `id` y por `where`, globals y borrado de referencia sin tocar el storage.
- `test/upload/upload-field-http.int.spec.ts` cubre el endpoint de opciones y el create multipart del destino: `Where` y función por operación, `createFields`, paginación, `canCreate`, `displayPreview`, `validateSelected`, búsqueda, previews, hooks, `access.create` denegado, `related-form` upload create/edit y serving con `?size=`.
- El populate resuelve uploads del nivel superior, de contenedores presentacionales y de `group`/`array`/`blocks`/`richText`; respeta `maxDepth` (default `0`) y `depth` sin consumir niveles por entrar en contenedores (`test/core/unit/nested-populate.unit.spec.ts`).
- La UI Admin ya no bloquea tipos complejos: el `DocForm` normal del drawer soporta todos los campos de la colección destino; el bloqueo legacy de `upload-required-fields` permanece solo en tests de su utilidad de core.

## Brechas

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| — | Sin brechas abiertas. Las limitaciones de populate anidado y de campos requeridos complejos están documentadas en `spec.md` como decisiones, no como trabajo pendiente. |

## Enfoque

1. **Implementado — Tipo y configuración:** mantener `UploadFieldType`, el union `ClientField`, sanitización/serialización y la validación de destinos alineados.
2. **Implementado — Persistencia/populate:** conservar las formas single, polimórfica y `hasMany`, `filterOptions`, depth y access read.
3. **Implementado — Admin base:** dropzone estilo Payload, drawer picker reutilizando `CollectionView` con semántica de selección conectada (single sin checkboxes/acciones, múltiple con checkboxes y doble clic para deseleccionar), drawer create/edit reutilizando `FormDrawer`/`DocForm`, bulk upload `hasMany` con `BulkUploadForm` estilo Payload, preview inmediato desde el objeto populado, fallback de hidratación, drag-and-drop con archivos reseleccionados y validación previa a añadir la referencia.
4. **Implementado — Subida y edición:** Create New y Edit delegan en el formulario normal de la colección destino o en el gestor múltiple; el endpoint conserva `createFields` para compatibilidad HTTP. La validación del bulk manager es por archivo (errores rojos/badges en sidebar) y bloquea el guardado conjunto si alguno es inválido.
5. **Implementado — Contrato `unique`/`hasMany`:** se rechaza la combinación durante la validación de configuración.
6. **Implementado — Verificación:** Local API (`test:upload-field:local-api`), HTTP (`test:upload-field:http`), runtime/config (`test:upload-field`) y checks de compilación de los componentes.

## Verificación

```
pnpm test:upload-field            # config, runtime y componentes
pnpm test:upload-field:local-api  # pipeline Local API con MemoryDatabase
pnpm test:upload-field:http       # endpoint de opciones y create multipart (requiere el dev server)
pnpm typecheck
```

Los tests HTTP requieren el dev server (`astro dev --background`) y la base de datos configurada; no hay cobertura de navegador automatizada, así que los checks de compilación de `svelte/compiler` y las aserciones HTTP del endpoint consumido se complementaron con validación manual en navegador real (pick, crear, drag-and-drop, editar, grid y menú de acciones).
