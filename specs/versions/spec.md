# Spec Versions, Drafts y Autosave — FlexiCMS

- **Referencia:** `docs/versions/overview.mdx`, `docs/versions/drafts.mdx`, `docs/versions/autosave.mdx` (Payload CMS; referencia de comportamiento, adaptada a FlexiCMS).
- **Ámbito:** historial de versiones de colecciones y globals; borradores, publicación, autosave, APIs Local/REST y vistas de versiones en el Admin.
- **Última actualización:** 2026-12-18 (`_status` oculto del formulario Admin como en Payload; antes, corrección del status localizado en el Admin: Changed / Currently Published / Document status)
- **Estado:** ⚠️ Paridad del ciclo Autosave→Publish→Autosave, listado Admin con snapshot Draft/Autosave activo, badges Draft/Changed y contención de reintentos fallidos implementadas y cubiertas por `test/core/integration/versions-store-test.int.spec.ts`, `test/core/integration/versions-drafts-test.int.spec.ts`, `test/astro/ssr/versions-admin-test.spec.ts` y `test/versions/versions-adapter.int.spec.ts` (PostgreSQL). Corrección 2026-12-18: el `_status` inyectado lleva `admin.components.Field = false` (sin `position: 'sidebar'`), por lo que no se renderiza como campo editable en main/sidebar/drawers; el estado se gestiona con la cabecera y las acciones publish/draft/unpublish (`packages/core/src/versions/status.ts`, `packages/core/src/admin/field-access.ts`, `test/versions/versions-config-test.int.spec.ts`, `test/core/unit/field-access.unit.spec.ts`). `pnpm test:versions` 15/15, typecheck y build pasan; `pnpm test:ssr` en verde (154 passed, 3 skipped). Pendiente: Mongo live/conformance, HTTP específico de Versions, QA visual/teclado y carreras cross-tab/multiwriter. La suite general (`pnpm test`) pasa en verde (117 archivos + 7 skipped; 748 tests + 41 skipped) verificado el 2026-12-15. `schedulePublish` cableado (V4.11): `flexicms.jobs.schedulePublish()` encola con `waitUntil` un task interno que el worker ejecuta con identidad de sistema, con UI en `DocForm`/`GlobalView` y endpoint `POST /api/flexicms-jobs/schedule-publish`; evidencia en `test/versions/schedule-publish.int.spec.ts` y `test/astro/ssr/schedule-publish-admin.spec.ts`. `localizeStatus` retirado en `configuration/localization/` F4 (V1.6 sustituida por la localización automática del `_status`). Corrección 2026-12-15: con `localization`, `revertVersionId`, `currentlyPublishedId` y `documentState` resuelven el `_status` (fila y snapshots) con el locale activo del Admin (`isPublishedForLocale`, `statusFromCookie`) en colecciones/globals, trash, account y drawers; se restaura `Changed`, `Currently Published` y `Document status: Published/Changed`; evidencia en `test/core/integration/localization-status.int.spec.ts` y `test/astro/ssr/versions-admin-test.spec.ts`. GraphQL queda diferido.
- **Depende de:** `../access-control/spec.md`, `../fields/default-fields/spec.md`, `../local-api/spec.md`, `../rest-api/spec.md`, `../database/postgres-adapter/spec.md`. `schedulePublish` necesita una infraestructura de jobs; la localización del `_status` vive en `../configuration/localization/` (R6, opción `localizeStatus` retirada).
- **Nomenclatura:** la instancia se llama `flexicms`; las referencias de Payload a `payload` se adaptan a `flexicms`/`req.flexicms`.

## Principios y alcance

Versions es opt-in y no altera el documento principal por sí solo: almacena snapshots completos en un almacén de versiones separado. Con drafts desactivado, cada escritura crea historial y el documento principal representa la última escritura. Drafts añaden una versión de trabajo separada del documento publicado; autosave reutiliza una versión de autosave en vez de acumular una por cada guardado.

El contrato cubre los tres documentos de referencia: Overview, Drafts y Autosave. Las operaciones GraphQL nombradas por Payload se registran como futura paridad, pero no forman parte de este contrato ejecutable ni de su DoD mientras FlexiCMS no tenga GraphQL.

## Requisitos

### V1 — Configuración

- **V1.1** Colecciones aceptan `versions: true` o un objeto de opciones. `true` habilita la configuración por defecto.
- **V1.2** `versions.maxPerDoc` limita el número de versiones por documento; default `100`; `0` conserva todas. El recorte se realiza por documento y no afecta a otros documentos.
- **V1.3** Globals aceptan igualmente `versions: true` u objeto. `versions.max` limita las versiones de ese global; debe ser entero. La documentación de referencia no fija default para `max`, por lo que FlexiCMS no inventará uno distinto sin decisión explícita.
- **V1.4** Colecciones y globals permiten `versions.drafts: true` o un objeto de opciones. Drafts requiere Versions.
- **V1.5** `versions.drafts.validate` default `false`; cuando es `true`, se validan los documentos draft al guardarlos explícitamente, conforme al modo Drafts de Payload. El autosave nunca aplica validación de campos (ni cliente ni servidor), aunque `drafts.validate` sea `true`; solo publicar/guardar explícito valida.
- **V1.6** ~~`versions.drafts.localizeStatus` default `false` (opción beta): localiza `_status`.~~ **Sustituida (2026-11-27) por `configuration/localization/` R6 (F4):** la opción ya no existe en FlexiCMS; el `_status` se localiza automáticamente cuando hay `localization` + drafts + al menos un campo `localized`, con publish/unpublish por locale y `publishAllLocales`/`unpublishAllLocales`. La eliminación de la opción tipada y esta actualización se hicieron en el mismo commit (aserción de rechazo en `test/versions/versions-config-test.int.spec.ts`).
- **V1.7** `versions.drafts.schedulePublish` habilita programación de publicación y despublicación. Su ejecución depende de un sistema de jobs que recoja y procese eventos futuros; configurar la opción sin un worker funcional no puede presentarse como publicación programada operativa. Cableado con `../jobs-queue/` (V4.11): `flexicms.jobs.schedulePublish()` con `waitUntil`; sin worker el job queda pendiente, nunca se simula con un timer HTTP.
- **V1.8** `versions.drafts.autosave` acepta `true` o un objeto de opciones y requiere drafts.
- **V1.9** Opciones de autosave: `interval` en milisegundos, default `800`, con guardado debounced; `showSaveDraftButton` default `false`, para mantener visible el botón “Save as draft” aunque autosave esté activo.

### V2 — Persistencia de versiones

- **V2.1** Cada colección con Versions obtiene un almacén/tabla independiente con patrón por defecto `_{slug}_versions`; el nombre permite el sufijo configurable por adapter (`versionsSuffix`, incluido el contrato de `postgresAdapter`). Globals tienen almacén propio por global.
- **V2.2** Cada registro de versión guarda un ID propio, `version` con una copia completa del documento en ese instante y metadatos `createdAt`/`updatedAt`. En versiones de colección también guarda `parent` con el ID del documento; las versiones de global no necesitan `parent`.
- **V2.3** El sobre de versión incluye `autosave` para identificar versiones creadas por autosave. Los campos dentro de `version` no se vuelven obligatorios por estar en el schema: un draft puede ser parcial/incompleto.
- **V2.3.1 — Base del ciclo autosave:** una versión autosave registra `autosaveBaseVersionId`, el ID de la versión no-autosave que inició su ciclo (o `null` si aún no existe una base). El metadato permite reutilizar solo el autosave perteneciente al draft activo sin sobrescribir autosaves históricos.
- **V2.4** La escritura de un documento cuando Versions está habilitado crea una versión. Si Drafts está deshabilitado, las escrituras actualizan el documento principal y mantienen el snapshot de historial en el almacén separado.
- **V2.5** Los adapters deben ofrecer el mismo comportamiento observable de versiones, retención, snapshots y restore. La API no depende de detalles específicos de PostgreSQL.
- **V2.6** El historial permite identificar al usuario responsable del cambio cuando la operación recibe un `user` autenticado (`req.user` en REST o `user` en Local API). La atribución se expone junto a la versión y distingue, cuando aplique, cambios de sistema/jobs sin usuario interactivo. FlexiCMS define el shape de metadata con sus IDs/colecciones; no copia nombres internos de Payload no definidos en estos documentos.

### V3 — API de versiones y access control

- **V3.1** Local API de colecciones expone `findVersions`, `findVersionByID` y `restoreVersion`; la de globals expone `findGlobalVersions`, `findGlobalVersionByID` y `restoreGlobalVersion`. Argumentos, opciones comunes y formas de resultado se detallan en `../local-api/spec.md`.
- **V3.2** REST expone las rutas de listar, consultar por ID y restaurar versiones de colecciones y globals, definidas en `../rest-api/spec.md`.
- **V3.3** `readVersions` en access de colección/global controla la lectura de versiones y oculta también las vistas correspondientes del Admin. Recibe `{ req }` y puede devolver booleano o `Where`; una constraint se aplica al almacén de versiones, no al documento original. El default de FlexiCMS sigue la política segura común de access (`Boolean(user)`). Un request con `overrideAccess: false` evalúa `readVersions`; el override mantiene la semántica documentada por Local API.
- **V3.4** Restore requiere autorización para leer la versión y para actualizar el documento/global de destino. Un restore no borra ni modifica los snapshots históricos existentes y deja un nuevo estado/versionado auditable.
- **V3.5** Las lecturas de versiones son paginadas y aceptan las opciones compatibles de consulta, profundidad, access, usuario y campos ocultos que detalla Local API. `locale`/`fallbackLocale` están implementados desde 2026-11-27 por `../configuration/localization/` F3 (L12/R17/R18): el snapshot se presenta al locale pedido y el raw conserva el mapa completo; evidencia `test/core/integration/localization-persistence.int.spec.ts`.

### V4 — Drafts y campo `_status`

- **V4.1** Drafts inyecta `_status` en colecciones/globals habilitados, con valores `draft` o `published` y default `draft`. El campo se integra con el contrato de campos generados de `../fields/default-fields/spec.md`. El `_status` inyectado no se renderiza como campo editable del formulario Admin: usa `admin.components.Field = false` (paridad Payload, sin `admin.position: 'sidebar'`); el estado visible se comunica mediante la cabecera/badge y las acciones publish/draft/unpublish. Evidencia: `packages/core/src/versions/status.ts`, `packages/core/src/admin/field-access.ts`, `test/core/unit/field-access.unit.spec.ts`.
- **V4.2** El Admin y la API distinguen los estados derivados del documento:
  1. **Draft**: nunca publicado; solo hay versiones draft.
  2. **Published**: publicado y sin draft posterior.
  3. **Changed**: existe una publicación y hay drafts posteriores no publicados.
- **V4.2.1** El estado visible del Admin refleja la versión activa después de guardar; un identificador de publicación recibido inicialmente por SSR no mantiene “Changed” después de publicar.
- **V4.2.2** Si un documento publicado recibe una edición draft/autosave, el Admin cambia inmediatamente a **Changed** y conserva la acción “Revert to published”, aunque la página se haya cargado inicialmente con el documento publicado.
- **V4.3** `draft` es una opción explícita distinta de `_status`: controla validación/lectura/escritura de versiones, no es por sí sola una garantía de privacidad ni sustituye Access Control.
- **V4.4** En el primer create, el documento se inserta en el almacén principal y se crea una versión, aunque `draft: true`; si se omite `_status`, comienza como `draft`. En writes posteriores, `draft: true` escribe solo la versión y no altera el documento principal publicado. Excepción: si la fila base nunca se publicó (`_status` distinto de `published`), el guardado draft refleja también los datos en esa fila para que la búsqueda y las lecturas sin `draft` lo encuentren; un documento con fila base publicada permanece intacto. `draft: false` u omitido escribe el documento principal y crea/actualiza la versión correspondiente.
- **V4.5** En create/update con `_status: 'published'`, publicar prevalece sobre `draft: true` y actualiza el documento principal como publicado. `draft: true` sin `_status: 'published'` no publica por sí mismo. El valor `_status: 'draft'` no desactiva por sí solo la validación de required: para guardar un documento incompleto se usa `draft: true`.
- **V4.6** Al leer con `draft: true`, `find`/`findByID` y las lecturas globales correspondientes devuelven la versión más reciente del almacén de versiones, sea draft o publicada. Sin `draft: true`, devuelven el documento principal y no sustituyen una publicación por drafts no publicados. Para documentos nunca publicados, el documento principal refleja la última edición draft (V4.4).
- **V4.7** Un documento creado antes de habilitar Drafts puede no tener `_status`; access/configuraciones deben poder tratar ese caso de forma explícita, incluida la opción de permitir documentos sin status como publicados durante la migración.
- **V4.8** `read` access sigue siendo la barrera de seguridad para drafts. La opción `draft` no filtra automáticamente documentos draft para usuarios anónimos. Los ejemplos/documentación deben mostrar cómo restringir `read` a `_status: 'published'` o permitir usuarios autenticados.
- **V4.9** `update` access puede restringir publicación mediante una constraint sobre `_status`; `create` evalúa el `data` entrante ya que aún no existe un documento. El Admin oculta Publish/Unpublish cuando el usuario no tiene permiso.
- **V4.10** Publicar se expresa guardando `_status: 'published'`; despublicar/unpublish, guardando `_status: 'draft'`. “Revert to published” descarta como estado activo los cambios draft al crear una nueva versión equivalente al estado publicado; conserva las versiones draft previas en el historial.
- **V4.11** `schedulePublish` permite a los editores programar publicación/despublicación futura desde el Admin y ejecuta esos eventos con identidad/contexto de sistema que respeta las reglas de access definidas para jobs (`jobs.access.queue` al encolar, `jobs.access.run` al despachar; el handler usa `overrideAccess: true`). El worker/cola es la dependencia `../jobs-queue/`, no un timer ligado al proceso HTTP. El task interno usa el slug reservado `schedulePublish`, rechazado en `validateConfig` si una config de usuario lo redefine.
- **V4.12 — Valores únicos vacíos en drafts:** un campo string con `unique: true` puede permanecer como `''` en más de un draft incompleto. Los adapters no consideran el string vacío como un valor único ocupado; valores no vacíos continúan sujetos a unicidad.

Ejemplo de aplicación (publicación pública; documentos legados sin status se tratan como publicados):

```ts
{
  versions: { drafts: true },
  access: {
    read: ({ req }) => req.user
      ? true
      : { or: [{ _status: { equals: 'published' } }, { _status: { exists: false } }] },
    readVersions: ({ req }) => Boolean(req.user),
  },
}
```

La aplicación decide por separado quién puede modificar `_status`/publicar; `draft: true` no sustituye este access.

### V5 — Parámetros `draft` y `autosave`

- **V5.1** Cuando Drafts está habilitado, `create`, `update`, `find` y `findByID` de colecciones aceptan `draft?: boolean`; las operaciones equivalentes de global son `updateGlobal` y `findGlobal`. Local API recibe la opción y REST el query parameter equivalente. La firma concreta y rutas están en las specs Local/REST.
- **V5.2** Las operaciones `update` aceptan `autosave?: boolean`. Solo tiene efecto como autosave cuando la colección/global tiene Drafts y Autosave habilitados; se guarda como una versión draft con `autosave: true`.
- **V5.3** Un request de escritura draft permite persistir documentos incompletos sin omitir el resto del pipeline (access, hooks, casting y demás validaciones aplicables); la opción de config `validate` controla la validación de documentos draft conforme a V1.5.
- **V5.4** La semántica de `draft`/`autosave` es común para Local API y REST; REST solo traduce query params/body a los argumentos Local API y no mantiene una implementación paralela.

### V6 — Autosave

- **V6.1** El Admin programa guardados debounced según `interval`; al cambiar campos no envía una escritura por cada evento inmediato.
- **V6.2** Los autosaves de un mismo ciclo de draft actualizan/reutilizan una sola versión marcada `autosave`, en lugar de añadir una versión por intervalo. Deben conservarse las otras versiones y el documento publicado.
- **V6.2.1 — Cierre del ciclo:** al guardar una nueva versión no-autosave (en particular al publicar), el ciclo autosave anterior queda cerrado y su snapshot permanece en el historial. Una edición posterior inicia otro registro autosave cuyo `autosaveBaseVersionId` apunta a la nueva versión base; los guardados siguientes reutilizan ese nuevo registro hasta que otra versión no-autosave cierre el ciclo.
- **V6.3** El estado del Admin informa cuándo se guardó por última vez y ofrece feedback de guardando/guardado/error; los errores no deben marcar como guardado el draft que no persistió.
- **V6.4** Con Drafts, las acciones estándar de guardar se sustituyen por guardar draft/publicar (y, cuando aplique, unpublish/revert to published); access controla su disponibilidad. Con autosave habilitado se oculta “Save as draft” por defecto; `showSaveDraftButton: true` lo muestra. Las acciones explícitas aplican las reglas de V4.
- **V6.5 — Autosave fuera de orden:** REST/Admin pueden enviar una revisión monotónica `X-FlexiCMS-Autosave-Revision`; una revisión menor que la ya persistida no reemplaza el snapshot autosave ni se devuelve como estado vigente. Local API sin revisión conserva el comportamiento serializado.
- **V6.6 — Publicación idempotente en Admin:** un cambio de `_status` causado por Publish no dispara un autosave posterior. Si el documento ya está publicado y su contenido no cambió, volver a pulsar Publish no escribe ni crea otra versión; si hay cambios, Publish permanece disponible.
- **V6.7 — Creación desde Admin:** al usar Crear en el listado de una colección no-upload con Drafts habilitado, el Admin envía el POST normal con `draft: true` y navega directamente al editor, sin renderizar `/create`. Conserva access, hooks, defaults y validaciones; `drafts.validate` controla si se puede crear vacío y, si falla, se abre el formulario `/create`. Una visita directa a `/create` mantiene el bootstrap inicial y reemplaza esa entrada en el historial al redirigir al editor. Las colecciones upload y las rutas contextuales con prefill conservan el formulario de creación.
- **V6.8 — Error de autosave:** si un autosave falla, el Admin muestra el error pero no vuelve a enviar automáticamente el mismo contenido ni repite su notificación. Un cambio posterior del contenido puede generar un nuevo intento; las acciones manuales de guardar/publicar siguen su flujo normal.
- **V6.9 — Errores de validación en Admin:** los errores de validación de una escritura no-autosave con `{ field, message }` se reflejan junto a sus campos y conservan el aviso global de error.
- **V6.10 — List View con Drafts:** en el Admin, las filas de colecciones con Drafts habilitado muestran el snapshot más reciente (incluido Autosave) tanto en el SSR inicial como en las recargas. La lectura usa la semántica `draft: true`; Versions sin Drafts sigue mostrando el documento principal. Se conserva el filtrado de fields/access del listado.

### V7 — Admin: listado de versiones

- **V7.1** La vista de edición muestra una acción/pestaña “Versions” con el total de versiones del documento/global.
- **V7.2** La vista lista versiones en tabla, con fecha de actualización ordenable (default descendente), Version ID y estado. Usa paginación y page size; el default para la vista será 10 por página, en consonancia con el ejemplo Payload.
- **V7.3** Cuando aplique, los badges diferencian `Autosave`, `Current Draft`, `Currently Published`, `Previously Published` y `Draft`. Una versión autosave puede mostrar dos badges: `Autosave · Current Draft` si pertenece al ciclo activo o `Autosave · Draft` si su ciclo se cerró. La publicación vigente mantiene `Currently Published` mientras existan cambios draft posteriores. Con `localization`, `_status` se resuelve en el locale activo del Admin (tanto en la fila principal como en los snapshots de versión), de modo que el badge del formulario y el encabezado “Document status” coinciden. El documento actual y su estado se identifican sin inferir el estado exclusivamente del orden de una página. La atribución del usuario responsable está disponible en la metadata/detalle de la versión cuando existe.
- **V7.4** La vista utiliza las APIs de versiones y respeta `readVersions`; acceso denegado no filtra los datos en cliente ni revela el contador.
- **V7.5** Se implementa para colecciones y se integra también con las vistas de globals, dado que Payload soporta versiones en ambos tipos.
- **V7.6** El contador de versiones visible en el formulario Admin se refresca tras una escritura exitosa, incluyendo autosave (que puede crear o reutilizar su snapshot), y respeta el total autorizado que devuelve `findVersions`.

### V8 — Admin: comparación JSON y restore

- **V8.1** Una versión abre una página de comparación con encabezado “Compare Versions”, selector “Comparing against” y la versión que se está visualizando. El selector permite elegir cualquier otra versión disponible; inicialmente compara un draft con la publicación vigente más reciente y, si no hay publicación previa, con la versión anterior disponible.
- **V8.2** La comparación se presenta como dos paneles JSON (anterior/seleccionada), no como controles de campo específicos. Muestra los valores anterior y nuevo y señala adiciones, cambios y eliminaciones con estados visuales distintos.
- **V8.3** `Modified only` es checkbox marcado por defecto. Marcado: se muestran únicamente las propiedades/rutas cuyo valor difiere, junto con sus valores anterior/nuevo. Desmarcado: se muestra el documento JSON completo a ambos lados y se resaltan solo las propiedades/rutas modificadas; las partes sin cambio quedan visibles sin marca.
- **V8.4** La comparación es estructural por propiedades JSON, no textual sobre el JSON serializado. Debe distinguir propiedad ausente de propiedad presente con `null`; cambios anidados se muestran en su ruta/contexto, y arrays se comparan como valores JSON completos para el field/path afectado. Metadatos del sobre de versión (`parent`, `autosave`, timestamps e ID de la versión) no se mezclan con el JSON del documento.
- **V8.5** La acción “Restore this version” restaura el snapshot seleccionado mediante la operación autorizada de restore, confirma éxito/error y vuelve a reflejar el estado vigente. No elimina la versión restaurada ni las versiones más recientes que ya existían.
- **V8.6** La comparación de propiedades/campos es JSON genérico; no se requiere una UI diff por tipo de field. La representación visual específica por campos podrá añadirse en otra spec futura sin cambiar el contrato de persistencia.
- **V8.7 — Implementación de UI:** la página Astro puede resolver autorización y cargar los snapshots en SSR, pero el control interactivo de comparación debe implementarse en componentes **Svelte** (`.svelte`), no como UI imperativa en un `.astro` con JavaScript/DOM APIs. El Astro entrega los snapshots ya autorizados y saneados al componente Svelte (por ejemplo, hidratado con `client:load`); selector, checkbox, alineación y render diff viven en Svelte.
- **V8.8 — Responsabilidades del diff:** un comparador estructural propio en TypeScript identifica cambios y rutas. `diff-match-patch-es` se usa solo como apoyo de presentación/alineación de texto por líneas en el modo de documento completo; nunca decide qué campos están modificados ni reemplaza el comparador estructural.
- **V8.9 — Sin modos configurables:** la UI fija el modo `line`; no ofrece opciones char/word. No se necesita `tokenize.ts` ni la implementación custom de word mode del ejemplo.
- **V8.10 — Render seguro y alineado:** convertir las operaciones de DMP en filas para dos paneles sincronizados. `equal` produce contenido en ambos lados; `delete` solo a la izquierda; `insert` solo a la derecha. Los hunks contiguos de delete/insert se alinean como una misma sustitución y se rellenan con filas vacías si un lado tiene más líneas. Texto de documento/diff se renderiza como texto escapado de Svelte; está prohibido interpolarlo en `innerHTML` o `{@html}`.
- **V8.11 — `Modified only` y contexto:** el modo marcado (default) parte de las rutas estructuralmente modificadas y proyecta ambos documentos a esas propiedades, conservando las claves y objetos ancestros necesarios para identificar el field. No se debe ocultar ciegamente todo `equal` textual: podría ocultar la clave/contexto que nombra un valor cambiado. Las porciones iguales que no sean contexto necesario se pueden ocultar; al desmarcar, se muestran ambos documentos completos y se marcan solo las rutas afectadas.
- **V8.12 — Serialización para line diff:** antes de llamar a DMP, serializar como JSON con indentación estable y orden determinista de claves de objetos, para que una diferencia de orden no parezca una edición. El orden de los elementos de arrays sí se conserva. La clasificación de cambios y el tratamiento atómico de arrays siguen viniendo de V8.4; en `Modified only` se muestra el array completo de ambos lados, no solo índices internos. En el modo completo las filas pueden alinearse por DMP, pero el estado de cambio pertenece al path del array completo, no a cambios semánticos por índice. La serialización debe conservar un mapa de path → rango de líneas para que la UI aplique esa marca estructural.

Como orientación de estructura (sin fijar nombres obligatorios), mantener separados el comparador puro (`src/lib/versions/compare.ts`), el adaptador de DMP que convierte operaciones en filas (`src/lib/versions/line-diff.ts`), el componente interactivo (`src/components/admin/VersionDiff.svelte`) y la página Astro que resuelve access y carga los datos saneados.

#### Modelo de datos para el comparador

El comparador estructural produce cambios independientes del DOM. `Missing` debe ser un sentinel (no `undefined` confundido con `null`):

```ts
type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue }
const MISSING = Symbol('missing')
type Missing = typeof MISSING
type Change = {
  path: Array<string | number>
  kind: 'added' | 'removed' | 'changed'
  before: JsonValue | Missing
  after: JsonValue | Missing
}
```

Compara recursivamente la unión de claves de objetos; escalares se comparan por valor y arrays como un único valor del path. Ejemplos: una clave nueva produce `before: Missing`; eliminarla produce `after: Missing`; `null` sigue siendo un valor presente. El mismo resultado `Change[]` sirve para proyectar `Modified only`, marcar el documento completo y probar el algoritmo sin montar componentes.

#### Uso de `diff-match-patch-es` para líneas

Una vez serializados los dos textos JSON canónicos para el panel completo, adaptar el line mode del playground. Bastan las funciones de conversión a caracteres de línea, el algoritmo principal, la conversión de vuelta y cleanup semántico:

```ts
import {
  diffLinesToChars,
  diffMain,
  diffCharsToLines,
  diffCleanupSemantic,
} from 'diff-match-patch-es'

const { chars1, chars2, lineArray } = diffLinesToChars(beforeJSON, afterJSON)
const operations = diffMain(chars1, chars2, { diffTimeout: 100 })
diffCharsToLines(operations, lineArray)
diffCleanupSemantic(operations)
```

Las operaciones `(0, text)`, `(-1, text)` y `(1, text)` se transforman en un modelo de presentación consumido por Svelte, por ejemplo `{ id, kind: 'equal' | 'removed' | 'added', beforeLine?, afterLine?, isContext }`. Equal se coloca en ambos lados; remove/add en su panel respectivo; una sustitución empareja líneas del mismo hunk y rellena el lado más corto con una celda vacía. Con `Modified only`, `isContext` mantiene visibles las claves/rutas necesarias para entender los fragmentos JSON aunque sean iguales. El wrapper `.added`/`.removed` del playground puede inspirar los estilos, no su escritura con `innerHTML`. DMP no sustituye al árbol `Change[]`: en `Modified only` la proyección estructural elimina fields sin cambio y mantiene el path/contexto; en modo completo se conservan las líneas iguales salvo las reglas especiales de arrays de V8.12.

### V9 — GraphQL diferido

- **V9.1** Se documentan como referencia, pero quedan fuera del DoD de esta spec, los campos/operaciones GraphQL de Payload (`version{...}`, `versions{...}`, `restoreVersion{...}` y variantes para globals). No se añadirán endpoints ni tipos GraphQL a FlexiCMS como parte de Versions mientras GraphQL siga fuera del alcance global.

## Definition of Done

- [x] V1: config Versions/Drafts/Autosave tipada y validada para colecciones y globals; defaults/retención documentados.
- [x] V2: snapshots completos separados, metadata (incluida atribución del usuario cuando existe y base del ciclo autosave) y retención implementados en adapters soportados; `versionsSuffix` configurable.
- [x] V3: seis operaciones Local API, rutas REST de colección/global, paginación, access `readVersions` y restore seguro.
- [x] V4: `_status`, estados Draft/Published/Changed sincronizados con la versión activa en Admin (incluido el primer autosave posterior a una publicación), semantics de create/update/read, Access Control, publicar/despublicar/revert, legado sin status y campos string únicos vacíos repetibles en drafts (V4.12).
- [x] V5: `draft` y `autosave` con semántica común y tipos/contratos actualizados en Local API/REST.
- [x] V6: autosave debounced, reuso dentro del ciclo draft y nuevo autosave tras publicar sin perder snapshots anteriores, estado visual, acciones configurables, descarte de revisiones autosave obsoletas, Publish idempotente, bootstrap/redirección de drafts al crear desde el Admin y contención de reintentos idénticos tras un fallo (V6.2.1, V6.6–V6.8).
- [x] V6.9: errores de validación REST de guardados manuales se vinculan con los campos del Admin y mantienen feedback global.
- [x] V6.10: la tabla de colecciones muestra el snapshot activo con Drafts en SSR y recargas; Versions sin Drafts mantiene el documento principal.
- [x] V7: pestaña/contador reactivo tras escrituras y tabla de versiones para colecciones/globals con badges combinables, paginación y atribución del usuario cuando existe.
- [x] V8: comparador estructural + render por líneas con `diff-match-patch-es`, componente Svelte, dos paneles alineados, selector, `Modified only` marcado por defecto, valores anterior/nuevo, render seguro y restore.
- [x] `schedulePublish` implementado y verificado con la infraestructura de jobs de `../jobs-queue/` (V1.7/V4.11): task interno resuelto por `jobs/registry.ts`, encolado con `waitUntil` vía `flexicms.jobs.schedulePublish`, ejecución por `flexicms.jobs.run`, UI en `DocForm`/`GlobalView` y endpoint `POST /api/flexicms-jobs/schedule-publish`. Evidencia: `test/versions/schedule-publish.int.spec.ts` (6 tests), `test/astro/ssr/schedule-publish-admin.spec.ts` y `test/jobs-queue/rest.int.spec.ts` (2 tests del endpoint); `pnpm test:versions` 15/15 y `pnpm test:jobs` 136/136 (ver recuento en `../README.md`). ~~`localizeStatus` queda implementable al cerrar i18n~~ **hecho (2026-11-27): retirado y sustituido por la localización automática del `_status` de `configuration/localization/` R6 (F4); ver V1.6 y `test/versions/versions-config-test.int.spec.ts`.**
- [ ] Tests finales de adapters Mongo/PostgreSQL, REST HTTP de Versions, concurrencia de autosave y QA visual/teclado del Admin. Las suites unitarias/API, `pnpm typecheck`, `pnpm test` y `pnpm build` están verdes; ver scripts citados en `tasks.md`.

## Decisiones y límites

- La forma del diff inicial es JSON estructural; no se importará literalmente el diff visual por controles de Payload.
- Los snapshots están en almacenamiento separado y no cambian la forma de los documentos principales salvo el campo `_status` cuando se habilitan drafts.
- `draft` no equivale a publicar y tampoco a una política de privacidad; la aplicación debe configurar `access.read` y `readVersions` deliberadamente.
- El core guarda metadata/referencia de upload en los snapshots, no una copia binaria. Hasta fijar una política de storage versionado, `update({ draft: true, file|filePath })` devuelve error 400; restore de snapshots upload necesita QA con storage.
- Las operaciones REST delegan en Local API; los nombres del runtime usan `flexicms`, no `payload`.
- GraphQL se difiere por decisión de alcance. `schedulePublish` quedó descrito con dependencia explícita de jobs y ese cableado ya está implementado (V4.11); `localizeStatus` fue retirado y sustituido por la localización automática del `_status` (`configuration/localization/` R6, F4).
- FlexiCMS usa IDs string UUID y `createdAt`/`updatedAt` camelCase; el envelope y tablas internas no exponen el `_id` de Mongo de Payload.
