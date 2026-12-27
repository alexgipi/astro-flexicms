# Spec Drawer de formularios relacionados — FlexiCMS

- **Referencia:** capturas de referencia proporcionadas por el usuario (tabla Join, drawer de edición/creación de Join y campo Relationship con sus drawers); formularios de colección definidos en [`../collection-form/`](../collection-form/).
- **Ámbito:** abrir en un drawer el formulario normal del documento relacionado desde acciones de los campos `relationship`, `join` y `upload`, en lugar de navegar a otra página. Incluye crear, editar, permisos, versiones/drafts y refresco del campo anfitrión.
- **Última actualización:** 2026-12-26
- **Estado:** ✅ Implementación, pruebas API/SSR y QA visual/teclado en navegador completadas (2026-12-26); fallback `drafts.validate` y ciclo polimórfico cubiertos en `test/astro/integration/form-drawer.int.spec.ts`. El campo `upload` reutiliza el drawer para crear/editar el documento destino (`fieldType: 'upload'`); su selección de existentes sigue usando un drawer propio de listado.
- **Depende de:** [`../collection-form/`](../collection-form/), [`../field-sidebar/`](../field-sidebar/), [`../../fields/relationship/`](../../fields/relationship/), [`../../fields/join/`](../../fields/join/), [`../../fields/upload/`](../../fields/upload/) y [`../../versions/`](../../versions/).
- **Fuera de alcance deliberado:** el drawer de selección de existentes del campo `upload` (listado reutilizando `CollectionView`) y el widget de archivo del formulario Media.

## Contexto y estado actual

`RelationshipField.svelte` ya muestra referencias como tags con una acción que navega al documento y un botón `+` que abre la ruta de creación en otra pestaña. `JoinField.svelte` muestra los resultados en tabla, con una columna `Type` predeterminada, enlaces al documento y una acción de creación que navega a `/admin/c/{collection}/create`. La ruta de creación de Join ya valida el contexto y preselecciona el campo `on` en servidor (`buildJoinCreatePrefill`).

`DocForm.svelte` y `buildFormMeta` ya implementan los formularios normales de create/edit, el field access y los flujos de Versions/Drafts. El drawer debe reutilizar esa experiencia, no construir una segunda implementación de formulario ni un CRUD paralelo. La invocación desde `relationship`/`join` no debe cambiar la URL principal ni desmontar el formulario anfitrión.

Las capturas muestran un panel blanco anclado a la derecha que ocupa casi todo el área disponible, con el Admin subyacente oscurecido. El encabezado, la metadata del documento, las acciones de guardar/publicar, el layout de campos principal/sidebar y el contenido del formulario coinciden con la vista normal de edición/creación.

## Requisitos

### FD1 — Alcance y activadores

- **FD1.1** En cada tag de `relationship`, la acción de edición abre el documento seleccionado en modo **edit** dentro del drawer. Para una relación polimórfica se usa el `relationTo` de ese tag, no la colección activa del picker.
- **FD1.2** El botón `+` de `relationship` abre en modo **create** un formulario de la colección activa del campo. En un campo polimórfico, la colección activa es la elegida en su selector.
- **FD1.3** En cada fila de `join`, la acción **Edit** abre el documento de esa fila en modo **edit**.
- **FD1.4** El botón **Nuevo {collectionName}** de `join` abre un formulario de creación de la colección destino en el drawer. Solo se ofrece cuando `allowCreate` lo permite y existe el contexto de padre persistido requerido.
- **FD1.5** La integración se aplica a los campos dentro de los formularios de colección, incluso si están anidados en contenedores de campos. Si `RelationshipField` se renderiza en un formulario de global, también puede abrir el drawer y debe conservar el contexto de ese global. `join` conserva el límite de la implementación actual para globals y no obtiene un contexto de padre ficticio.
- **FD1.6** No se modifican los enlaces ni acciones del listado de colecciones ni las rutas normales de create/edit. El drawer se abre únicamente desde las acciones descritas en esta spec.

### FD2 — Apariencia y comportamiento del drawer

- **FD2.1** El drawer es un panel modal superpuesto, anclado a la derecha, de gran ancho como en las referencias, con el formulario anfitrión visible/oscurecido detrás. En pantallas estrechas ocupa el viewport disponible sin desbordamiento horizontal.
- **FD2.2** El encabezado muestra el título del documento según `useAsTitle` (o `[Untitled]` mientras no haya título), botón de cierre y, cuando el documento existe, un badge con su ID. Un create aún no persistido muestra el contexto `Creating new {collectionName}` y no inventa un ID. Si hay descripción de colección, se conserva. El enlace standalone "Volver a {collection}" se sustituye por el cierre del drawer. La barra de acciones conserva el estado, fechas, Versions/Drafts y acciones aplicables del formulario normal.
- **FD2.3** El formulario mantiene el layout y comportamiento estándar de `DocForm`: campos, sidebar (`admin.position`), validación, access, versiones, drafts, autosave, toasts y acciones aplicables al documento. No se simplifica a un subconjunto de campos.
- **FD2.4** Guardar/crear/editar dentro del drawer no navega a la ruta standalone. Los errores se muestran con los mismos mensajes globales y errores inline que en el formulario normal.
- **FD2.5** La UI tiene semántica modal accesible: nombre accesible, foco contenido mientras está abierto, cierre por control visible y Escape, y restauración del foco al activador. Abrir un drawer no debe producir formularios HTML anidados; el drawer se monta fuera del `<form>` anfitrión o usa una composición equivalente válida.
- **FD2.6** El cierre de un formulario create sin persistir descarta sus datos locales. Si el drawer ya realizó el bootstrap persistido de un draft, cerrarlo no elimina ese documento ni su historial; el draft sigue disponible en la colección.
- **FD2.7** Un formulario relacionado puede contener otros campos `relationship`/`join`; abrir otro drawer desde él debe conservar la pila/contexto modal y devolver el foco al formulario que lo abrió, sin navegar fuera del documento anfitrión original.

### FD3 — Metadatos, documento y seguridad

- **FD3.1** El formulario del drawer obtiene la misma metadata serializable que el flujo standalone (`buildFormMeta`/`FormFieldMeta`) y el documento inicial mediante código SSR o un endpoint Admin equivalente. Debe respetar el usuario Admin actual y aplicar el mismo field access/read filtering que la vista normal.
- **FD3.2** El servidor resuelve y valida el campo anfitrión, la colección relacionada y el modo solicitado. No confía en un `collection`, `fieldPath`, `id` o contexto Join arbitrarios enviados por el cliente.
- **FD3.3** La edición solo se permite si el documento existe, es legible y el usuario puede actualizarlo. La creación solo se permite si `access.create` autoriza al usuario. Las acciones Edit/Crear se ocultan o deshabilitan cuando corresponda; los endpoints vuelven a validar permisos y no dependen del estado visual.
- **FD3.4** Para `relationship`, el documento destino debe pertenecer a uno de los `relationTo` permitidos por el campo; se conservan `filterOptions`, access y las reglas para referencias polimórficas.
- **FD3.5** Para `join`, el servidor resuelve el campo Join configurado, colección destino, relación `on` y documento padre autorizado. El prefill de `on` se produce con el mecanismo server-side existente; no se acepta un prefill suministrado libremente por el cliente.
- **FD3.6** La edición del documento relacionado afecta únicamente a ese documento. No guarda automáticamente ni altera otros campos del formulario anfitrión, salvo la selección explícita que resulte de crear desde `relationship`.

### FD4 — Edición desde Relationship y Join

- **FD4.1** El botón Edit de un tag carga el snapshot que corresponde al editor normal: con Drafts habilitado, el snapshot draft/autosave activo; en otro caso, el documento vigente. Se abre en modo edit con el ID y metadata normal.
- **FD4.2** Al guardar cambios en el drawer de `relationship`, la referencia conserva exactamente su forma (ID simple o `{ relationTo, value }`) y el tag actualiza su título desde el documento devuelto, aplicando `useAsTitle`/`relationTitleFields` y fallbacks existentes. No se añade ni se quita una selección por el mero hecho de editarla.
- **FD4.3** Al guardar cambios en el drawer de `join`, se actualizan en la tabla las columnas visibles de la fila afectada, sin recargar ni navegar el formulario padre. El Join continúa siendo virtual: ninguna acción envía el campo Join en el body del documento padre.

### FD5 — Crear desde Relationship

- **FD5.1** Sin Drafts habilitado en la colección destino, abrir `+` presenta un formulario `create` sin crear previamente un documento. Guardar crea el documento mediante el flujo normal; tras éxito, el drawer se cierra y se selecciona la referencia nueva en el campo Relationship. Cancelar/cerrar antes de guardar no cambia el valor del campo.
- **FD5.2** Con `versions.drafts` habilitado, abrir `+` intenta crear primero un documento inicial vacío mediante el pipeline normal con `draft: true`. Si se crea, el drawer pasa a modo edit y muestra el ID, `_status: 'draft'`, las acciones y metadata de Drafts normales. La nueva referencia se añade al draft local del campo cuando el bootstrap devuelve un documento válido; el documento anfitrión se persiste únicamente cuando se guarda su propio formulario.
- **FD5.3** `versions: true` sin `versions.drafts` no habilita el bootstrap: se utiliza el create normal de FD5.1. El criterio es Drafts habilitado, no solo la existencia de historial Versions.
- **FD5.4** Si `drafts.validate` u otra validación normal impide crear el documento vacío, no se omiten validaciones ni se inserta directamente al adapter. Se mantiene el formulario en modo create con errores del servidor y se permite completar los campos antes de crear; no se muestra un ID ni se altera la selección hasta que exista un documento válido.
- **FD5.5** El guardado posterior del drawer usa el flujo estándar del formulario (incluidos Save as draft, Publish, Unpublish, autosave y permisos si aplican). No se fuerza la publicación de un draft por haber sido creado desde un campo Relationship.

### FD6 — Crear desde Join y tabla sin Type

- **FD6.1** La tabla no muestra una columna fija `Type`. Su primera columna es la primera columna efectiva de `joinColumns` (por defecto `ID`), seguida por el resto de columnas configuradas/resueltas.
- **FD6.2** El valor de la primera columna se presenta con el formato del listado (por ejemplo, badge `ID: 23`) y una acción de icono **Edit** en la fila. Esta acción abre el documento en el drawer; no abre una pestaña nueva.
- **FD6.3** `admin.disableRowTypes` deja de controlar la presentación: no se renderiza `Type` con ninguna configuración. Si se conserva en el tipo público por compatibilidad, queda obsoleto y sin efecto visual.
- **FD6.4** **Nuevo {collectionName}** abre el formulario create del destino dentro del drawer. Se aplica el prefill server-side existente para `on`, usando el padre persistido, y se muestran los campos con sus defaults y estado iniciales normales.
- **FD6.5** Con Drafts habilitado, se crea el documento inicial draft al abrir el formulario mediante el flujo FD5.2. La relación padre se incluye en ese primer create validado, por lo que el Join puede reflejar el nuevo draft. Sin Drafts se presenta un create no persistido y la fila aparece solo después de guardar con éxito.
- **FD6.6** Al completar create, edit o una operación de guardar/publicar que actualice el documento destino, el Join vuelve a consultar su valor con los mismos límites, orden, columnas y access existentes. No se modifica ni persiste el documento padre para refrescar la tabla.
- **FD6.7** Si `allowCreate` es `false`, el padre no tiene ID persistido o create/update está denegado, la acción correspondiente no se presenta y no puede invocarse el flujo por una petición manipulada.
- **FD6.8** Al cerrar el Drawer, el Join vuelve a refrescarse con el último documento conocido. Una respuesta de refresco anterior no puede sobrescribir una posterior; los snapshots draft/autosave o publicados ya recibidos se conservan al aplicar lecturas posteriores del Join.

### FD7 — Integración con Versions/Drafts y regresiones

- **FD7.1** El drawer de edición usa el estado activo del documento y todas las acciones normales de Versions/Drafts. El drawer de creación respeta la distinción entre Versions sin Drafts y Versions con Drafts definida en FD5.
- **FD7.2** Si una operación del formulario relacionado falla, el drawer permanece abierto y muestra el error estándar. La operación fallida no añade/elimina una referencia Relationship ni presenta una fila Join que el servidor no haya creado; se conserva cualquier selección draft previa válida.
- **FD7.3** Autosave, Publish, Unpublish y Revert actualizan la vista del drawer y, cuando corresponda, refrescan el título/tag o fila Join con el snapshot devuelto/activo; no provocan navegación del formulario anfitrión.
- **FD7.4** El campo `upload` reutiliza este drawer para **Create New** y **Edit** con `fieldType: 'upload'`: Create New abre el formulario create de la colección destino (o, en `hasMany`, el flujo `Add files` + gestor de subida múltiple con sidebar, navegación, `Edit all`, errores por archivo y guardado conjunto) y Edit abre el documento Media existente; al guardar/crear se refresca la tarjeta del campo. **Choose from existing** mantiene su drawer propio con el listado/grid reutilizado de `CollectionView` y selección conectada (sin acciones de borrado).

## Definition of Done

- [x] FD1: activadores de Relationship y Join abren el formulario target adecuado sin navegar.
- [x] FD2: drawer modal accesible, composición sin formularios anidados y layout responsive implementados; la inspección visual/teclado queda pendiente.
- [x] FD3: metadata/documento seguros, access del formulario normal y validación server-side del contexto.
- [x] FD4: editar documentos relacionados conserva la referencia/Join y refresca etiquetas/filas tras guardar.
- [x] FD5: creación desde Relationship respeta Drafts, selección posterior y create normal sin Drafts, incluido el fallback de validación en la implementación.
- [x] FD6: tabla Join sin Type, acción Edit y creación contextual en drawer con refresh inline.
- [x] FD6.8: cierre refresca la fila y se descartan respuestas antiguas; `test/astro/admin/join-refresh.spec.ts` verifica orden de solicitudes y overlay de snapshots sobre las filas base.
- [x] FD7: Version/Draft/Autosave y permisos conservan sus semánticas; `upload` reutiliza el drawer para create/edit y su picker de existentes mantiene drawer de listado.
- [x] Pruebas de componente/API de drawer cubren fallback `drafts.validate` y callbacks polimórficos de extremo a extremo; pruebas API principales pasan en `test/fields/joins-test.int.spec.ts`. *Evidencia 2026-12-26: `test/astro/integration/form-drawer.int.spec.ts` (3 tests: fallback Join/Relationship con `drafts.validate: true` sin documento prematuro, ciclo polimórfico `labels`/`topics` create/edit y rechazo de target ajeno, bootstrap de draft permisivo).*
- [x] QA visual/teclado en navegador para capturas, focus trap y viewport ancho/estrecho. *Evidencia 2026-12-26 (producto `439f01bf…` y `Clothing → Pants` en `templates/basic`): diálogo `role="dialog" aria-modal="true"` con foco inicial en `.fd-close`, `body.style.overflow=hidden`, cero `<form>` anidados, `embedded DocForm`; Escape cierra y restaura foco al trigger; focus trap en 640px (último→primer foco dentro del panel), panel width=640, drawer anidado Pants→Clothing (2 `.fd-panel`, Escape cierra solo el superior); Join variant drawer con badge ID/estado Published y cierre por backdrop; foco/teclado verificados.*
- [x] `pnpm test:ssr`, `pnpm typecheck` y `pnpm build` pasan.

## Fuera de alcance

- Cambiar el drawer propio de selección de existentes de `upload` o su listado/grid reutilizado de `CollectionView`.
- Cambiar las rutas standalone de create/edit, el listado de colecciones o el formulario de globals por motivos ajenos a abrir `relationship` desde un formulario global.
- Cambiar el contrato de persistencia del campo Relationship o hacer que Join persista en el documento padre.
- Permitir crear desde Join sin un padre persistido o ignorar `allowCreate`/Access Control.

## Decisiones de FlexiCMS

- El formulario dentro del drawer es `DocForm`/el formulario estándar en modo embebido, no una implementación paralela. Los mensajes de interfaz conservan la localización y convenciones del Admin FlexiCMS.
- La creación inicial de un draft es una escritura real del pipeline FlexiCMS. Cerrar el drawer no revierte ni elimina versiones ya creadas.
- La creación desde el drawer es una excepción contextual nueva; no altera el flujo de la ruta `/admin/c/{collection}/create` ni el comportamiento documentado para sus prefills por URL.
- El cambio de presentación del Join se especifica aquí y en [`../../fields/join/`](../../fields/join/); la relación inversa sigue siendo virtual y el prefill continúa resolviéndose en servidor.
