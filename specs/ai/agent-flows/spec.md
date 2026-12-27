# Spec Agent flows del asistente AI — referencias, preflight, batch y refresco

- **Referencia:** Vercel AI SDK v7 (`ToolLoopAgent`, `tool()`, `toolApproval`, `toModelOutput`, custom data parts del UI message stream, `ai/test`) y la Local API de FlexiCMS (`specs/local-api/`).
- **Ámbito:** evolución de las tools predefinidas para flujos conversacionales fiables: `content_describe` consciente de referencias, `content_validate` (preflight), `content_findOrCreate`, batch explícito (`content_createMany`/`content_updateMany`/`content_deleteMany`), señal `changedCollections` con refresco del formulario, e instructions de flujo guiado. No incluye tools de negocio (→ `specs/ecommerce/ai-product-flows/`), el asistente público ni bulk por `where`.
- **Última actualización:** 2026-12-26
- **Estado:** ✅ Implementada y verificada (Fases 1–6 + cierre 2026-12-25 + follow-up QA 2026-12-26): R1–R7 en verde (describe consciente de referencias, preflight/findOrCreate, señal/refresco/locks, batches con helper compartido, instructions guiadas), docs, typechecks/build/unit/determinista, live re-run con Vercel AI Gateway (`deepseek/deepseek-v4.1-flash-1214`) **15/15** (memory y PostgreSQL real con `EVAL_DATABASE_URL`) y QA navegador sesión 3 + sesión 4 (golden flows completos y F3 en vista ajena). Follow-up 2026-12-26: refresco en sitio de lista/documento propio sin recargar la página ni cortar el chat, y resumen legible de aprobación para tools app-level (`ensureVariantType`/`generateProductVariants`/`setProductCategories` + fallback genérico). Los comentarios del template quedan excluidos por ser WIP del usuario.
- **Depende de:** [`predefined-tools`](../predefined-tools/) (base `content_*`/`admin_*`, widgets, aprobaciones), [`../../local-api/`](../../local-api/), [`../../admin/locked-documents/`](../../admin/locked-documents/), [`../../database/transactions/`](../../database/transactions/), [`../../versions/`](../../versions/) (Drafts).
- **Relacionado:** [`evals`](../evals/) (verificación e iteración), [`../../ecommerce/ai-product-flows/`](../../ecommerce/ai-product-flows/) (recipes que reutilizan el helper de R6), `templates/basic/flexicms.config.ts`.

## Contexto y decisiones

El asistente falla hoy en creaciones con relaciones/joins por **brechas estructurales de las tools**, no (solo) por capacidad del modelo:

- `content_describe` **omite** los campos `join` (`EXCLUDED_FIELD_TYPES = new Set(['join', 'ui'])` en `packages/ai/src/server/content-tools.ts`) y `content_create`/`content_update` los rechazan en `assertDataShape`: el modelo no sabe que `products.variants`, `variantTypes.options` o `product_categories.subcategories` existen.
- `content_describe` no expone `description` de campos ni `useAsTitle` ni `admin.tree`, y su `inputSchema` es `z.strictObject({})` (sin scope): vuelca el catálogo entero por token.
- No existe preflight: el modelo descubre campos faltantes/inválidos solo cuando `content_create` falla, sin estructura para preguntar antes.
- No existe señal de cambios: el formulario abierto no se entera de las escrituras del chat y exige reload manual.
- La creación con variantes exige orquestar multi-paso por IDs (find/create tipos → opciones → update del producto → N variantes) que los modelos pequeños no encadenan de forma fiable, y cada `content_create` pide una aprobación propia.

Decisiones explícitas:

- **Fundación AI SDK (principio normativo):** toda pieza de esta spec se construye sobre capacidades nativas del SDK v7, auditándolas antes de escribir código propio:

  | Requisito | Capacidad SDK que lo cubre |
  | --- | --- |
  | Aprobaciones batch (R6) | `toolApproval`/`needsApproval` existentes — sin protocolo de aprobación custom |
  | Señal `changedCollections` (R4) | custom data parts del UI message stream — sin canal lateral ni polling |
  | Tools y salida al modelo | `tool()`/`defineFlexiTool` y `toModelOutput` existentes |
  | Client tools `admin_*` | puente de client tools existente (`admin-tools.ts`) |
  | Jobs/servidor | `createFlexiAgent`/`ToolLoopAgent` existentes |

  La instrucción de cargar la skill `ai-sdk` del harness (y contrastar con `migrate-ai-sdk-v6-to-v7` ante discrepancias de versión) vive como primera tarea de cada fase en `tasks.md`; el texto canónico de la spec referencia "AI SDK v7".
- **Batch explícito ≠ bulk por `where`:** `predefined-tools` diferió el bulk por `where` (R3.5 y Fuera de alcance); esta spec añade batch con **datos/IDs explícitos** — el usuario aprueba documentos concretos, no un criterio. El bulk por `where` sigue fuera de alcance.
- **Recipes de dominio fuera del core:** el cartesiano de variantes y las cadenas de categorías son negocio (`specs/ecommerce/ai-product-flows/`, app-level vía `tools: {}`); esta spec solo exporta el helper de ejecución batch (R6.6).
- **El guion conversacional no es una máquina de estados:** los principios de R5 viven en instructions y se refinan con el protocolo de iteración de `specs/ai/evals/` (R4 de esa spec).
- **Refresco sin machacar:** la señal de cambios refresca el formulario solo cuando procede y nunca sobrescribe cambios sin guardar del usuario.

## Requisitos

### R1 — `content_describe` consciente de referencias

- **R1.1** Scope por objeto: `content_describe` acepta `collection?: string` / `global?: string` (mutuamente excluyentes, validados contra el scope de `contentTools`) y devuelve la metadata completa solo de ese objeto. Sin parámetros mantiene el comportamiento actual (compatibilidad con `predefined-tools` R2.1).
- **R1.2** Joins visibles: para cada campo `join`, describe expone metadata read-only `{ name, type: 'join', join: { collection, on, maxDepth? } }` (sin valores de documentos) con la pista de escritura: los joins se escriben creando/actualizando documentos en `join.collection` con `join.on` apuntando al ID del padre.
- **R1.3** Enriquecimiento de metadata: describe incluye `description` de campo cuando esté configurada, `useAsTitle` de la colección y `admin.tree` (`parentField`/`field`/`sortField`); los campos `relationship`/`upload` añaden la pista de que sus valores son IDs resolubles con `content_find`.
- **R1.4** Los joins siguen sin ser seleccionables en `select` ni escribibles en `data` (`assertSelectAllowed`/`assertDataShape` se mantienen): la mejora es de visibilidad para que el modelo sepa cómo escribir en la colección destino, no de superficie de escritura.

### R2 — `content_validate` (preflight sin escritura)

- **R2.1** `content_validate({ collection, id?, data, draft?, locale? })`: valida un borrador de documento contra la estructura de la colección **sin persistir** y devuelve `{ valid, missing[], invalid[], hints[] }` compacto. Sin `id` valida como create (data completa); con `id` valida como update parcial de la Local API: solo los campos presentes en `data` se validan (no re-marca como faltantes los requeridos no enviados del documento existente/draft; sí los enviados vacíos), tras verificar que el documento existe. *(Aclarado 2026-12-25 por QA live PG: alineado con `validateFieldsData`/update real; evidencia `content-tools.ts` + test R2.1 update parcial.)*
- **R2.2** Validación estructural equivalente a la de create/update en V1: campos requeridos, tipos, opciones de `select`/`radio`, cardinalidad `hasMany`, IDs de relaciones existentes (comprobación vía Local API con `overrideAccess: false`). Las validaciones de hooks de negocio **no** se ejecutan en V1 (limitación documentada: sus errores se siguen reportando al crear/actualizar con el formato de error seguro existente).
- **R2.3** `hints[]` incluye por campo de relación el `useAsTitle` de la colección destino y la sugerencia de resolver candidatos con `content_find`; si la colección tiene Drafts, la sugerencia de crear con `draft: true`.
- **R2.4** Sin `needsApproval` (no escribe). Mismo scope (`collections`/`globals`), `overrideAccess: false`, `user`, `req`, límites de `data` y errores seguros que las tools de lectura.

### R3 — `content_findOrCreate`

- **R3.1** `content_findOrCreate({ collection, match: { field, value }, data, draft?, locale? })`, `needsApproval: true`. Busca por `match` (`equals`): si existe exactamente un documento → devuelve `{ created: false, doc }` **sin modificarlo**; si no existe → crea con `data`; si existen varios → error seguro listando los candidatos (nunca elige en silencio).
- **R3.2** `match.field` debe ser un campo real de la colección; la descripción de la tool guía al modelo a preferir campos únicos (`slug`, `name`, `sku`).
- **R3.3** Mismas reglas de scope/access/validación de `data` que `content_create`; `toModelOutput` compacto: `{ created, id }`.

### R4 — Señal `changedCollections` y refresco del host

- **R4.1** Toda tool de escritura efectiva (`content_create`, `content_update`, `content_updateGlobal`, `content_delete`, `content_findOrCreate` y las batch de R6) marca la colección/global objetivo como afectada.
- **R4.2** El chat handler acumula los afectados y emite un **custom data part** del UI message stream (nombre sugerido `flexicms-changed`, payload `{ collections: string[], globals: string[] }`) en la misma respuesta. El descriptor `admin.chat` no cambia (es un part de datos, no config).
- **R4.3** El host (`AdminChat`/`ai-ui`) escucha el part y, vía puente docform/listado existente, recarga las opciones de relationship/join y las listas de la vista **solo si** la vista abierta referencia una colección afectada. **Nunca machaca cambios sin guardar:** con dirty state muestra aviso/toast con acción de recargar; sin dirty refresca en silencio. *(Aclarado 2026-12-26 por follow-up QA: la vista propia se refresca **en sitio** — lista vía puente `admin-list-bridge` que ejecuta `load()` de `CollectionView`, documento/global vía `refreshDocumentFromServer` de `DocForm` que re-consulta el doc solo si está limpio — sin recargar la página ni cortar el stream del chat; `window.location.reload()` queda solo como fallback sin puente o en vistas sin refresco en sitio.)*
- **R4.4** `admin_refresh_form` (client tool nueva, `adminTools.refreshForm`, default `false`): fuerza la recarga de las options del formulario abierto; no-op seguro sin puente o sin form montado. Se anuncia solo con puente (paridad con `predefined-tools` R4.3).
- **R4.5** Locks: las tools de escritura pasan `overrideLock: false` a la Local API (hoy el default `true` ni consulta la tabla de locks, `enforceDocumentLock` en `packages/core/src/local-api/operations.ts`). Un lock vivo de **otro** usuario produce 423 visible al modelo; el lock propio nunca bloquea (semántica Local API existente). La interacción con el ciclo Read-Only/Take Over de `admin/locked-documents/` queda documentada (el formulario abierto detecta la escritura vía R4.3 y ofrece recargar).

### R5 — Instructions de flujo guiado

- **R5.1** Con `contentTools` activo, el asistente Admin recibe instructions de sistema **aditivas** (se componen con las del proyecto, no las sustituyen) que fijan estos principios:
  - (a) validar con `content_validate` y preguntar al usuario lo que falte o sea ambiguo antes de escribir;
  - (b) resolver relaciones buscando candidatos con `content_find` y proponiendo opciones (nunca inventar IDs);
  - (c) en jerarquías con `admin.tree`, incluir la cadena de ancestros;
  - (d) con Drafts habilitado, las lecturas usan la última versión por defecto (snapshot draft/autosave; no pasar `draft: false` salvo que se pida contenido publicado explícitamente), crear como draft por defecto; si el usuario pide publicar/despublicar documentos existentes, usar `content_update`/`content_updateMany` con `status: 'published' | 'draft'` (requiere aprobación); si no, sugerir publicar desde el formulario;
  - (e) los joins se escriben creando documentos en la colección destino con el campo `on` apuntando al padre.
- **R5.2** El **texto literal** de estas instructions es ajustable (vía el protocolo de iteración de `specs/ai/evals/`) sin cambio de contrato; los principios (a)–(e) sí son contrato.
- **R5.3** Desactivables con `contentTools.flowInstructions: false` (default `true`), validadas en forma como el resto de claves de `contentTools`.
- **R5.4** Se componen solo en el chat Admin con UI; en jobs/servidor las tools siguen disponibles sin estas instructions (paridad con R9.6 de `predefined-tools`).

### R6 — Batch explícito (datos/IDs explícitos, nunca `where`)

- **R6.1** `content_createMany({ collection, docs: data[] (1–MAX_BATCH_DOCS), draft?, locale? })`, `needsApproval: true`, **una sola aprobación por lote**. Cada doc se valida con las mismas reglas que `content_create` (`assertDataShape` por doc). **All-or-nothing:** ventana transaccional de `database/transactions/` con rollback conjunto; si el adapter no soporta transacción, degradación documentada stop-on-first-error devolviendo `{ created: [...], failed: { index, error } }`.
- **R6.2** `content_updateMany({ collection, updates: [{ id, data }] (1–MAX_BATCH_DOCS), draft?, status?, locale?, autosave? })`, `needsApproval: true`, misma semántica transaccional; `autosave` solo si la colección lo permite (misma validación que `content_update`). `status: 'published' | 'draft'` publica el último snapshot draft de cada documento o los despublica (solo con Drafts; una aprobación para el lote).
- **R6.3** `content_deleteMany({ collection, ids: [] (1–MAX_BATCH_DOCS) })`: opt-in `delete: true` + `write: true` como `content_delete`, `needsApproval: true`, misma semántica transaccional.
- **R6.4** Límites y seguridad: `MAX_BATCH_DOCS` como constante exportada (25 sugerido), size caps por doc, mismo scope (`collections`/`globals`), `overrideAccess: false`, `user`, `req`, `overrideLock: false` (R4.5). Ninguna tool batch acepta `where`.
- **R6.5** Aprobación legible: la UI de aprobación de los batches renderiza un resumen compacto por doc (título/`useAsTitle` + campos clave), no el JSON crudo del input. *(Extendido 2026-12-26: `summarizeApprovalInput` aplica también a tools app-level — resumen específico para las recipes de producto y fallback genérico legible para cualquier tool de proyecto — sin exponer JSON crudo.)*
- **R6.6** **Helper de ejecución compartido** (loop + ventana transaccional + reporte de fallo/degradación) exportado desde `@flexicms/ai/server` para que las recipes de `specs/ecommerce/ai-product-flows/` lo reutilicen sin duplicar semántica.
- **R6.7** Widgets por defecto en `@flexicms/ai-ui` (tabla compacta de afectados, paridad R9 de `predefined-tools`) y `toModelOutput` compacto: `{ created: n, ids }` / `{ updated: n }` / `{ deleted: n, ids }`; paridad de claves del manifiesto testeada.
- **R6.8** Coherencia: el bulk por `where` diferido en `predefined-tools` (R3.5 y Fuera de alcance) **sigue fuera**; esta spec no lo introduce ni debilita sus garantías de auditoría.

### R7 — Verificación

- **R7.1** Tests de R1: joins visibles en describe (sin valores de documentos), `description`/`useAsTitle`/`admin.tree` presentes, scope por objeto y compatibilidad del comportamiento sin parámetros.
- **R7.2** Tests de R2/R3: preflight estructural (create y update, hints de relación/drafts), findOrCreate hit/miss/múltiples, sin aprobación en validate y con aprobación en findOrCreate.
- **R7.3** Tests de R4: part `flexicms-changed` emitido por cada escritura, refresco solo de vistas afectadas, dirty nunca machacado (toast con acción), `overrideLock: false` con 423 de lock ajeno y paso con lock propio, `admin_refresh_form` opt-in y no anunciada sin puente.
- **R7.4** Tests de R6: límites, validación por doc, rollback transaccional (adapter con transacción), degradación stop-on-first-error (adapter sin), aprobación única por lote, widgets/`toModelOutput`, exportación y reutilización del helper.
- **R7.5** Tests de R5: composición aditiva con instructions del proyecto, `flowInstructions: false`, omisión en jobs, principios (a)–(e) presentes.
- **R7.6** Typechecks `@flexicms/{ai,ai-ui,plugin-ai,astro}` y `templates/basic`, build del template y suites `pnpm run test:ai` en verde.

## Definition of Done

- [x] R1: describe consciente de referencias con scope por objeto (joins, `description`, `useAsTitle`, `admin.tree`) sin romper el contrato sin parámetros. *Evidencia: `packages/ai/tests/content-tools.test.ts` (R7.1, 4 tests) + escenario `describe-joins-and-scope` del harness de evals activado y en verde; suite `pnpm --filter @flexicms/ai test` 51/51.*
- [x] R2: `content_validate` preflight estructural con hints y sin escritura, con semántica de update parcial alineada con la Local API. *Evidencia: `packages/ai/src/server/content-tools.ts` (`preflightDocument`/`validateStructuralFields`/`validateReferenceFields`), tests R2 en `packages/ai/tests/content-tools.test.ts` (incluido update parcial con requerido no presente) y escenario `validate-asks-first` en verde; corrida live PG 2026-12-25 15/15.*
- [x] R3: `content_findOrCreate` con aprobación y semántica hit/miss/múltiples. *Evidencia: `content-tools.ts`, tests R3 (hit/miss/múltiples/errores seguros) y escenarios `find-or-create-{hit,miss,multiple}` activos y en verde.*
- [x] R4: señal `changedCollections` + refresco del host sin machacar dirty + `admin_refresh_form` opt-in + `overrideLock: false`. *Evidencia: `changes.ts`/`chat-handler.ts`/`content-tools.ts`, `createFlexiChat` `onData`, `admin-changed-refresh.ts`, `AdminChat.svelte`, `DocForm`/`RelationshipField`/`JoinField`, `admin_refresh_form` en `admin-tools.ts`; tests `chat-handler.test.ts`, `admin-changed-refresh.unit.spec.ts`, `agent-flows-locks.unit.spec.ts` y escenario `changed-signal-emitted`; QA F4/F5 en `specs/ai/evals/qa-log.md` y F3 selectividad en vista ajena en sesión 4 (2026-12-25). Follow-up 2026-12-26: refresco en sitio propio — `admin-list-bridge.ts` + registro en `CollectionView.svelte` (`refresh-list` → `load()`), `DocForm.refreshDocumentFromServer` (`refresh-document`, solo clean, actualiza draft/baselines/versiones/referencias) — sin reload ni corte del chat; evidencia `test/ai/admin-changed-refresh.unit.spec.ts` (7 tests).*
- [x] R5: instructions de flujo guiado aditivas con principios (a)–(e) y escape `flowInstructions: false`. *Evidencia: `flow-instructions.ts`, `chat-handler.ts`, `plugin.ts`, tests `flow-instructions.test.ts` + `plugin.test.ts`.*
- [x] R6: batch explícito con aprobación única, semántica transaccional y degradación, límites, widgets y helper compartido exportado. *Evidencia: `server/batch-write.ts` (`runBatchWrite`/`MAX_BATCH_DOCS`), `content_createMany`/`content_updateMany`/`content_deleteMany`, `ContentBatchWidget.svelte`, `approval-summary.ts` (batches + recipes de producto + fallback genérico app-level); tests `batch-tools.test.ts`, `agent-flows-batch.unit.spec.ts`, `approval-summary.test.ts` y escenarios batch activos.*
- [x] R7: suites, typechecks y build en verde; `spec.md`/`plan.md`/`tasks.md`/`specs/README.md` actualizados en el mismo commit al cerrar fase. *Evidencia: typechecks `@flexicms/{ai,ai-ui,plugin-ai,astro}` + `templates/basic`, build del template, `@flexicms/ai` 71/71, `@flexicms/ai-ui` 23/23 (incluye resúmenes de recipes + genérico), `plugin-ai` 17/17, `pnpm run test:ai` central 62 pass + 1 skip (unit ai/ 47 pass + 1 skip), `pnpm eval:ai` live **15/15** memory y **15/15** PostgreSQL real (`deepseek/deepseek-v4.1-flash-1214`, `last-run.json` `database: "postgres"`); QA sesión 4 2026-12-25 (golden flows completos + F3 vista ajena); follow-up 2026-12-26 con `admin-changed-refresh.unit.spec.ts` 7/7 y QA navegador de lista/edición propia sin reload. Comentarios del template excluidos por instrucción del usuario (WIP).*

## Fuera de alcance

- Bulk por `where` (sigue diferido como en `predefined-tools`).
- `content_duplicate`/`content_restore` (registrados como candidatos futuros: parity con `duplicate` de la Local API y restore de trash).
- Aprobación de "plan completo" multi-step y widget interactivo de selección (candidatos; medir primero con el protocolo de `specs/ai/evals/`).
- Tools de negocio ecommerce (→ `specs/ecommerce/ai-product-flows/`).
- Métricas de fatiga de aprobaciones y scorecard por modelo (→ Fuera de alcance de `specs/ai/evals/`).
- Asistente público `site`.
