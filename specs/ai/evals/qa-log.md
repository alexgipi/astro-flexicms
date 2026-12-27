# QA log del asistente AI — hallazgos e iteración

- **Spec:** [`spec.md`](./spec.md) R4 — protocolo de iteración y retroalimentación.
- **Formato de entrada:** fecha · escenario · fallo observado (excerpt del transcript/captura) · hipótesis · cambio aplicado (a/b/c) · resultado del re-run.

## Protocolo (loop a/b/c)

Por sesión, sobre el hallazgo más reciente:

1. **Correr** el escenario (live con `pnpm eval:ai`, o navegador con [`qa-checklist.md`](./qa-checklist.md)) y **capturar** el transcript (se persiste solo en `test/ai/evals/transcripts/`).
2. **Diagnosticar** sobre el transcript.
3. Aplicar el **cambio más pequeño viable**, en este orden:
   - **(a)** ajuste de instructions/texto del asistente (sin cambio de contrato);
   - **(b)** fix de tool contra un requisito existente de `agent-flows`/`predefined-tools`;
   - **(c)** hueco real de contrato → **enmienda fechada** en la spec afectada (nunca rewrites silenciosos).
4. **Re-correr** el escenario y confirmar mejora antes de cerrar la entrada.

Guardrails de enmienda (R4.3, reglas de `AGENTS.md`): aditivas, con fecha y evidencia; al cerrar fase se actualizan en el mismo commit `spec.md` (DoD), `plan.md`/`tasks.md` (Estado) y `specs/README.md`. El texto literal de instructions no es contrato (paridad agent-flows R5.2).

> **Nota de proveedor:** las entradas históricas de abajo se registraron cuando el asistente usaba Groq (`GROQ_API_KEY`/`GROQ_MODEL`, modelos `openai/gpt-oss-*` y `qwen/qwen3.8-27b`). Desde el cambio a **Vercel AI Gateway**, el harness live (`pnpm eval:ai`) y `templates/basic` usan `AI_GATEWAY_API_KEY` y el modelo `deepseek/deepseek-v4.1-flash-1214` (`AI_GATEWAY_MODEL` opcional); las variables `GROQ_*` ya no se leen.

---

## 2026-12-26 — Follow-up QA: refresco en sitio de vista propia y aprobaciones legibles de tools de proyecto

- **Hallazgo que cierra (sesión 4, 2026-12-25):** en la lista de la colección propia (`products`), `planChangedRefresh` devolvía `reload` y recargaba la página en mitad del stream del chat; las cards de `ensureVariantType`, `generateProductVariants` y `setProductCategories` mostraban solo nombre + Approve/Deny.
- **Cambio aplicado (rama b, contra R4.3 y recipes):** `planChangedRefresh` devuelve `refresh-list`/`refresh-document`/`refresh-form` (fallback `reload` solo sin puente); `CollectionView` registra `admin-list-bridge` (`load()` en sitio) y `DocForm` expone `refreshDocumentFromServer` solo con formulario limpio (nunca pisa dirty; recarga si el doc ya no existe). `summarizeApprovalInput` añade resúmenes específicos para las tres recipes + fallback genérico legible para tools app-level (nunca JSON crudo), y `docs-flexicms/ai/{agent-flows,product-flows}.md` actualizados.
- **Verificación:** `pnpm --filter @flexicms/ai-ui test` **23/23**, `pnpm --filter flexicms-test-suite exec vitest run --project unit ai/` **47 pass + 1 skip**, typechecks `@flexicms/{ai-ui,astro}` y `templates/basic` en verde; `test/ai/admin-changed-refresh.unit.spec.ts` 7/7 (plan `refresh-list`/`refresh-document`, puente de lista, wiring en `AdminChat`/`CollectionView`/`DocForm`) y `packages/ai-ui/tests/approval-summary.test.ts` (recipes + genérico).
- **QA navegador 2026-12-26 (Admin real `templates/basic`, `localhost:4321`, Chrome vía browse):**
  - **Aprobación legible + refresco de lista propia:** en `/admin/c/products`, pedir `setProductCategories` para asignar `Men` a `Pantalón deportivo`; la card renderizó `Assign 1 category to product 'f393ea65-…'` + filas `Categories (1): fc8af091-…`, `Include ancestors: yes`, `Append: no`. Antes de aprobar se fijó `window.__qaMarker = 'followup-2026-12-26'`; tras Approve el tool quedó `Done`, el marker y la conversación completa siguieron presentes (sin reload de página), la tabla conservó sus 10 filas y la URL no cambió. ✅
  - **Refresco de documento propio:** en `/admin/c/products/f393ea65-…` (formulario limpio), repetir `setProductCategories` con `Men`; card con el mismo resumen, Approve → `Done`, marker `followup-edit-2026-12-26` y chat presentes, formulario actualizado (`Clothing → Pants → Men`, `Clothing → Pants`, `Clothing`) sin reload de página. ✅
  - **Datos:** ninguna escritura neta cambió los datos del usuario (el producto ya tenía esa categoría y sus ancestros); las tablas de `content_find` del chat mostraron los duplicados `Men` existentes sin tocarlos.

---

## 2026-12-25 — Cuarta sesión QA navegador (golden flows completos + F3 vista ajena) + live PostgreSQL real

Sesión con `templates/basic` en dev server background (`astro dev` pid 11136, reiniciado tras config), Chrome real vía extensión browse (`qa-ai`), usuario QA admin `qa-ai@flexicms.test` (creado en la DB local del template). Capturas en `test/ai/evals/transcripts/2026-12-25-1102--qa-browser-ai-golden-f3/`. Al cierre se limpió la fila autosave de `_posts_versions` creada por la prueba F3 y se paró el dev server; no quedaron bases `flexicms_eval_*`.

### F3 — Selectividad en vista ajena (PASS)

- **Flujo:** abrir el post `Post de prueba numero uno` (colección `posts`, referencias `users`/`media`), editar el título a `Post de prueba uno numero QA F3 dirty` sin guardar (dirty), marcar `window.__qaMarker = 'f3-foreign-view'` y pedir en el chat crear la categoría `QA F3 Categoría` (`qa-f3-categoria`) en `product_categories` usando `content_create`; aprobar la card.
- **Observado:** el widget `Content updated` confirmó la creación; el marker de página siguió presente, el título dirty quedó intacto y **no hubo toast ni reload** (la vista `posts` no referencia `product_categories`). Capturas: `f3-01-dirty-post.png`, `f3-02-approval.png`, `f3-03-after-approve.png`. ✅ cierra el único check pendiente del checklist F3.
- **Nota:** el autosave de `posts` (intervalo 800ms) grabó una revisión draft al teclear; al revertir el título y teclear de nuevo se limpió el estado; la fila autosave sobrante se eliminó de `_posts_versions` como limpieza de QA.

### F6 — Golden flows de producto en navegador real (PASS)

- **Crear producto con variantes desde cero:** en la lista `Products` se pidió "Quiero crear una camiseta nueva con variantes." El asistente respondió preguntando datos (variable, tipos/opciones, precio); se respondió con título `Camiseta QA Flujo`, slug `camiseta-qa-flujo`, tipo `Talla` con S/M/L, 10 unidades de inventario por variante. Se aprobaron `content_create` (`g1-02-approval-content_create.png`), `ensureVariantType` (`g1-01-approval-ensureVariantType.png`; reutilizó Talla existente y creó solo M y L) y ya en dashboard (vista ajena, para no interrumpir el stream con el reload de la propia lista) `generateProductVariants` (`g1-a1-generateProductVariants.png`, widget `Variants generated · 3 created`: S/M/L) y `content_updateMany` (`g1-a2-content_updateMany.png`, inventario 10). Estado DB verificado: producto `Camiseta QA Flujo` draft `enableVariants: true` con `variantTypes: [Talla]`; 3 variantes draft sin SKU con `combinationKey` y títulos S/M/L; `inventory: 10` en las tres. Captura final `g1-dashboard-final.png`. ✅
- **Observación no bloqueante (UX):** en la lista de la colección propia (`products`), aprobar una escritura que afecta a `products` dispara `planChangedRefresh → reload` y recarga la página en mitad del stream del chat (se pierde la conversación en curso). El flujo se completó desde una vista ajena (dashboard). Candidato futuro: refrescar la lista sin reload o persistir la conversación; el contrato actual (`agent-flows` R4.3) pide recargar la lista y nunca pisar dirty.
- **Añadir opción a tipo existente:** pedir añadir `XXL` (`label 'XXL'`, `value 'xxl'`) a `Talla` sin duplicar tipo ni opciones; una sola card `ensureVariantType` aprobada (`g2-a1-ensureVariantType.png`); resultado `Done` y DB: sigue habiendo 1 tipo `Talla`, opciones S/M/L/XL/XXL, sin recrear variantes. Captura `g2-final.png`. ✅
- **Eliminar variante sin existencias:** primero se puso el inventario de `Camiseta QA Flujo — S` a 0 con `content_update` aprobado (`g3-a1-content_update.png`, `g3-step1-final.png`). El primer intento de borrado de S + comprobación de XL **falló** porque el asistente respondió que no tenía acción de borrado: `templates/basic/flexicms.config.ts` no habilitaba `contentTools.delete: true` y la UI real no anunciaba `content_delete` (`g3a-no-delete-tool-failed.png`). **Cambio aplicado (rama b/c de contrato/config):** añadir `delete: true` a `contentTools` del template, meta-test de paridad en `harness.meta.unit.spec.ts`, doc `docs-flexicms/ai/product-flows.md` (el ejemplo debe incluir `delete: true`) y reiniciar el dev server. **Re-run:** pedir de nuevo eliminar S (confirmando) y comprobar XL; card `content_delete` aprobada (`g3b-a1-content_delete.png`), S eliminada y XL reportada como que nunca existió sin borrar nada (`g3b-final.png`). DB final: variantes L y M con inventario 10, sin S; se conserva la opción XL del tipo. ✅
- **Categorías con ancestros:** cubierto en sesión 3; sin regresiones observadas. Datos QA creados: producto draft `Camiseta QA Flujo` (+ M/L), opción `XXL` en Talla, categoría `QA F3 Categoría`, usuario `qa-ai@flexicms.test`.

### Live `pnpm eval:ai` contra PostgreSQL real (PASS 15/15)

- **Cambio de harness (aditivo, `EVAL_DATABASE_URL`):** sin la variable sigue memory; con ella, cada escenario crea una base PostgreSQL desechable (`flexicms_eval_<id>`) con `postgresAdapter` y la elimina en `dispose()` (runners/probes en `finally`), y `last-run.json` registra `database: "postgres"`. Meta-tests: backend memory/postgres y paridad `delete: true` del template (`harness.meta.unit.spec.ts` 8/8).
- **Hallazgos y fixes durante la corrida PG (rama b, contra requisitos existentes):**
  1. `update-many-delete-many` hacía timeout: el fixture usaba pool `max: 2` y dos tools batch aprobadas a la vez (`content_updateMany` + `content_deleteMany`) agotaban las conexiones; con `max: 8` pasó.
  2. `golden-product-with-variants`: `ensureVariantType` devolvía `The requested resource was not found.` en `prepareVariantOption` (hook beforeValidate) al no ver el tipo recién creado en la misma transacción PG. Causa: el `req` de hooks no llevaba el `transactionID` de la ventana exterior y lecturas/validaciones usaban el pool principal. Fix: `operationDb` para lecturas y validaciones en `packages/core/src/local-api/operations.ts`, `transactionID` copiado al `req` de hooks en `createCollectionOpCtx`/`createGlobalOpCtx`, hooks de `packages/core/src/commerce/product-variations.ts` pasan `req`; tests unit (`transactions-window.unit.spec.ts` 8/8) y live PG (nuevo test de lecturas/validaciones anidadas en `transactions.int.spec.ts`; en la corrida local MongoDB no estaba disponible y ese bloque live quedó en error de conexión, no relacionado con este cambio).
  3. `content_validate` sobre un draft variante devolvía `missing: ['sku']` al validar `{ inventory: 10 }` y el modelo pedía SKU en vez de actualizar inventario; la Local API update real solo valida campos del patch. Fix: preflight de update valida solo campos enviados (required ausente solo en create), test en `packages/ai/tests/content-tools.test.ts` (R2.1 update parcial), doc `docs-flexicms/ai/agent-flows.md`.
- **Resultado final:** `pnpm eval:ai` con `EVAL_DATABASE_URL` → **15/15 pass** (`last-run.json` timestamp `2026-12-25T11:08:45.563Z`, `database: "postgres"`, modelo `ai-gateway:deepseek/deepseek-v4.1-flash-1214`). Sin bases temporales residuales. Usuario QA `qa-ai@flexicms.test` y sesiones eliminados tras la sesión.

---

## 2026-12-24 — Tercera sesión QA navegador (F1 batch/F2 batch/F3/F4 clean/F6 golden) + live re-run AI Gateway

Sesión con `templates/basic` en dev server reiniciado tras el build (`astro dev` en background; pid 20396) y Chrome real vía extensión browse (tab `qa-product2`). Capturas en `test/ai/evals/transcripts/2026-12-24-2158--qa-browser-product-flows/`.

### F1 — Aprobación legible de batch (PASS)

- **Flujo:** en el formulario de `Producto de prueba` (producto variable), pedir en el chat: "Crea en un solo lote las categorías 'QA Cat Uno' (slug 'qa-cat-uno') y 'QA Cat Dos' (slug 'qa-cat-dos') usando content_createMany. Tienes mi confirmación."
- **Observado:** la card renderizó `content_createMany` · `Approval required` con resumen compacto por documento: `Create 2 document(s) in 'product_categories'`, filas `#1: QA Cat Uno (slug: qa-cat-uno)` y `#2: QA Cat Dos (slug: qa-cat-dos)`, botones Approve/Deny (`f1-batch-approval-summary.png`). Una sola aprobación ejecutó el lote completo; API confirma las 2 categorías creadas (`GET /api/product_categories`). ✅

### F2 — Widget de batch y widget de variantes (PASS)

- **Batch:** tras aprobar, se renderizó el widget tabla por defecto `Created · 2` con columnas ID/TITLE/SLUG/BODY/CREATEDAT (`f2-batch-widget.png`); el texto final no menciona widgets/UI. ✅
- **Variantes (`ai-product-flows` R2.6):** `generateProductVariants` sobre `Producto de prueba` (tipo Color; opciones Azul/Verde/Rojo/Negro) mostró card de aprobación `generateProductVariants · Approval required` (`f2-generate-variants-approval.png`) y tras aprobar el widget tabla `Variants generated · 4 created` con título e ID por variante (`f2-generate-variants-widget.png`). Estado final vía API: 4 variantes nuevas en `draft`, `sku` vacío y `title` recalculado por el servidor; las 2 combinaciones existentes (Plateado/Dorado) se saltaron sin duplicarse. ✅

### F3/F4 — Refresco sin reload y sin toast con formulario limpio (PASS parcial)

- **Observado:** con el formulario del producto abierto y limpio, al aprobar el batch de `product_categories` (colección referenciada por el relationship `categories` del producto) y `generateProductVariants` (join `variants`) la página **no se recargó** (la conversación y el widget se conservaron) y no apareció toast; el refresco de options sigue el camino `refresh-form` cubierto por `planChangedRefresh` (`test/ai/admin-changed-refresh.unit.spec.ts`). ✅ rama clean/relacionada; la selectividad en vista ajena sigue cubierta solo por unit test (pendiente QA visual dedicada).

### F6 — Golden flows de producto (PASS)

- **Categorías con ancestros:** pedir `setProductCategories` para asignar `Men` (hija de `Pants`) a `Pantalón deportivo`; aprobación `setProductCategories · Approval required` (sin resumen de input: observación no bloqueante), Approve y la API devolvió `categories: [Men, Pants, Clothing]` (hoja + ancestros) y la página recargó por la señal `flexicms-changed` (`f6-categories-after-approve.png`). ✅
- **Crear/ajustar variantes:** cubierto arriba con `generateProductVariants` y widget; el flujo conversacional completo (producto variable → tipo → opciones → combinaciones → existencias) más "añadir opción a tipo existente" y "eliminar variante sin existencias" quedan verificados en live (ver abajo). ✅
- **Datos QA creados:** `product_categories` con prefijo `QA Cat` (`qa-cat-uno`, `qa-cat-dos`) y 4 variantes draft nuevas (Azul/Verde/Rojo/Negro) en `Producto de prueba`; `Pantalón deportivo` con categorías `Men`, `Pants`, `Clothing`.
- **Observaciones de modelo (no bloqueantes):** `content_find` con `draft: true` sobre `variantTypes` devolvió `Drafts is not enabled for 'variantTypes'` y el modelo reintentó sin `draft` (se reforzó la instruction (d) para no adivinar `draft`); la card de aprobación de tools de proyecto no muestra resumen de input (solo nombre + botones), candidato futuro de UX.

### Re-run live con Vercel AI Gateway (`deepseek/deepseek-v4.1-flash-1214`)

- **Primer re-run (2026-12-24, tras implementar recipes):** **6 pass / 7 fail / 0 pending** (`test/ai/evals/transcripts/last-run.json`). Diagnóstico en transcripts:
  - `update-and-deny-delete`, `find-or-create-miss`, `update-many-delete-many`: el modelo pedía confirmación por texto en vez de llamar a la tool (la aprobación nativa es la confirmación). **Cambio rama (a):** texto de `CONTENT_FLOW_INSTRUCTIONS` (a) aclarando que si el usuario ya dio los datos se llame directamente a la tool; su card de aprobación es la confirmación. **Re-run:** los tres en PASS.
  - `describe-joins-and-scope`: la aserción buscaba el primer `content_describe` de la sesión (el live hacía varios) y el turno no pedía scope explícito. **Cambio de escenario (no contrato):** aserción selecciona el call con `input.collection === 'products'`; turno pide "Describe solo la colección products". **Re-run:** PASS.
  - `create-many-rollback`: el escenario live dependía de que el modelo enviara un campo inexistente que no está en el turno. **Cambio de escenario:** seed con tag `gamma` existente y lote `beta`+`gamma` (segundo choca con unique → rollback completo); script/assert/rúbrica ajustados. **Re-run:** PASS.
  - `product-variants-baseline` / `categories-ancestors-baseline`: sustituidos por los golden flows de `specs/ecommerce/ai-product-flows/` (`golden-product-with-variants`, `golden-add-option-to-type`, `golden-assign-categories-ancestors`, `golden-delete-variant-no-stock` con `fixture: 'template'`, `tools: productTools` e instructions del template).
- **Segundo re-run:** **13 pass / 2 fail**; fallos:
  - `describe-joins-and-scope`: el modelo llamó `content_describe {}` sin scope pese al turno; con el turno explícito y aserción corregida → PASS en re-run focalizado.
  - `golden-delete-variant-no-stock`: el modelo preguntó si borrar la S y dudó entre "sin existencias" y borrar. **Cambio rama (a):** guion de `PRODUCT_FLOW_INSTRUCTIONS` aclara que "sin existencias" con `inventory 0` es una variante existente que se borra con `content_delete` si el usuario lo pide, que "nunca existió" se reporta sin borrar, y que la card de aprobación es la confirmación (no pregunta extra por texto); turno deja explícita la confirmación de borrado. **Re-run focalizado:** PASS.
- **Golden flows live:** `golden-product-with-variants` PASS (10 tool-calls; `ensureVariantType` → `content_create` → `generateProductVariants` → inventario 10), `golden-add-option-to-type` PASS, `golden-assign-categories-ancestors` PASS, `golden-delete-variant-no-stock` PASS tras el ajuste. **Cierre:** re-run completo final registrado al pie (`last-run.json` 15/15).
- **Hallazgo de harness:** `fixture: 'template'` + `tools` por escenario ya están soportados por `createEvalFixture(kind)`/`driveScenario` y los probes `tool:<name>` consultan también las tools de proyecto.
- **Cierre final (re-run completo 15/15, `last-run.json` timestamp 2026-12-24T21:12:36Z):** dos ajustes más tras la corrida de cierre: (1) `update-and-deny-delete` se dividió en dos turnos ("Renombra…" y "Ahora bórralo.") con una respuesta intermedia en el script determinista — el modelo pedía aclaración sobre un rename seguido de borrado del mismo documento; re-run focalizado y completo en PASS. (2) `ensureVariantType` deriva `value` del `label` en minúsculas (`S`→`s`) cuando se omite, alineado con `valueKey` (V8): una corrida live creó `L/M/S` en mayúsculas y hacía fallar el assert de opciones del golden; test de contrato y docs actualizados; `golden-product-with-variants` y la suite completa en PASS (`15 passed`, 110s).

---

## 2026-12-24 — Segunda sesión QA navegador (F1 denegación/F2 widgets/F4 dirty/F5 guards) + re-run live bloqueado por cupo

Sesión con `templates/basic` en `pnpm dev` (dev server pid 8188; entonces con el proveedor anterior Groq y modelo `qwen/qwen3.8-27b`) y Chrome real vía extensión browse; capturas en `test/ai/evals/transcripts/2026-12-24-0641--qa-browser-remaining/`. Al cerrar se paró el dev server (`astro dev stop`) y se cerró la pestaña QA.

### F1 — Aprobación + denegación (PASS)

- **Flujo:** pedir `content_updateGlobal` sobre `site_settings` (`company_name`) tras `content_describe`; en la primera petición el modelo (qwen) alucinó nombres de campo y respondió sin tool; al corregir con "Usa content_describe…" mostró `Content schema` y la card `content_updateGlobal · Approval required` con Approve/Deny (`f1-approval-card-update-global.png`).
- **Resultado:** clic en **Deny** → `output-denied`, el asistente responde que el cambio quedó denegado y `GET /api/globals/site_settings` confirma `company_name: ""` intacto (`f1-after-deny.png`). ✅ denegación respetada; no se ejecuta ni insiste.

### F2 — Widgets por defecto y respuesta sin mencionar UI (PASS)

- **Flujo:** aprobar `content_updateGlobal` de `tagline` a `'QA Widget'` (`f2-approval-approve.png`).
- **Resultado:** se renderizaron los widgets por defecto `ContentDescribeWidget` y `ContentMutationWidget` (`Content updated …`) en `.fc-chat-tool-widget`; el texto final "Listo, tagline de Site Settings ahora está en 'QA Widget'" no menciona widgets/UI ni inventa datos (`f2-widget-success.png`). Tagline persistido en API. ✅

### F4 — Dirty protegido (PASS parcial: rama dirty)

- **Flujo:** abrir global `site_settings`, editar `company_name` a `QA Dirty Company` sin guardar; pedir `content_updateGlobal` de `company_name` a `QA Toast` (con `content_validate` previo, gracias a las flow instructions) y aprobar.
- **Resultado:** la escritura persiste (`GET /api/globals/site_settings` → `company_name: "QA Toast"`), el formulario **no se recarga** ni machaca el draft (`#fld-company_name` sigue `QA Dirty Company`) y aparece el toast `Content changed by the assistant` / descripción + acción **Reload** (texto observado en DOM `[data-sonner-toast]`; ver `f4-dirty-form-preserved.png` sin toast por caducidad de captura). ✅ dirty protegido.
- **Pendiente de medición:** rama sin dirty (refresco silencioso) y refresco de solo-options de relationship/join (F3) no se validaron en navegador en esta sesión; cubiertos por tests unitarios `planChangedRefresh`/`refreshForm` y payload del part.

### F5 — Dirty guard de navegación (PASS)

- **Flujo dirty:** en `product_categories` (`Clothing`) editar `title` a `Clothing QA dirty`; pedir "Navega a la lista de Posts". `admin_navigate` dispara `window.confirm` con el mensaje de conflicto; **dismiss** → aparece error de tool seguro `Navigation cancelled: the current form has unsaved changes.`, la URL no cambia y el campo conserva `Clothing QA dirty` (`f5-dirty-navigation-blocked.png`).
- **Flujo limpio:** recargar la misma vista (limpio) y repetir → navega a `/admin/c/posts` sin diálogo (`f5-clean-navigation-ok.png`). ✅

### Hallazgos / notas de modelo (rama a candidata, no bloqueantes)

- **M1:** qwen a veces responde texto sin llamar tool aunque el contexto trae `docId`; pedir explícitamente `content_describe`/tool y luego confirmar funciona. En una petición intentó `admin_set_form_fields` para una escritura pedida como base de datos: las instrucciones de contexto aún priorizan el form abierto; candidato a clarificar en texto de instructions (R5.2) si se repite.
- **M2:** un `content_update` sobre `product_categories` falló como `Tool execution failed` (mensaje genérico de error seguro); no se pudo determinar la causa exacta (posible validación de hook/slug) y el modelo pidió el ID de nuevo. Se mantiene la sanitización segura; revisar si conviene exponer mensajes de hooks de negocio ya seguros.
- **Datos QA creados:** `site_settings.tagline = QA Widget`, `site_settings.company_name = QA Toast` (prefijo QA), y un borrador sucio local no guardado en la pestaña cerrada.

### Re-run evals deterministas y live

- **Determinista:** todos los escenarios activos (incluidos `validate-asks-first`, `find-or-create-*`, `create-many-rollback`, `update-many-delete-many`, `changed-signal-emitted`) en verde; `pnpm --filter flexicms-test-suite exec vitest run --project unit ai/evals/` → **15 pass + 1 skip** (skip = resumen cuando no quedan pendientes), y suite unit completa **365 pass + 1 skip**.
- **Live (in-process):** intento (con el proveedor anterior Groq y modelo `qwen/qwen3.8-27b`) → **1 pass / 12 fail / 0 pending** (solo `read-propose-candidates` pasó antes de agotar el cupo diario de tokens: `TPD 200000` con `qwen3.8-27b`; `update-and-deny-delete` falló por assert de estado antes del 429, el resto por 429). El reintento por defecto 120b también quedó en 429 `RPD 100/100`. Evidencia en `test/ai/evals/transcripts/` (`last-run.json` y transcripts de los fallos). No es un fallo del harness: ambos proveedores del plan gratuito agotaron cupo diario con la sesión QA + re-runs; reanudar live/QA cuando resetee el cupo (o con otra key/modelo con cupo).

---

## 2026-12-24 — agent-flows Fase 2: `content_validate` + `content_findOrCreate` activan 4 escenarios (cierra QA1)

- **Escenarios:** `validate-asks-first`, `find-or-create-hit`, `find-or-create-miss`, `find-or-create-multiple` (deterministas; requirements `tool:content_validate` / `tool:content_findOrCreate`).
- **Hallazgo que cierra:** QA1 (campos `required` descubiertos solo al fallar el create): el preflight estructural devuelve `{ valid, missing, invalid, hints }` sin escribir ni pedir aprobación; `hints` incluye `useAsTitle` destino + `content_find` y `draft: true` con Drafts; hooks/custom validators fuera en V1 (documentado en la description).
- **Cambio aplicado (rama b — fix de tool contra requisito existente):** implementación agent-flows R2/R3 en `packages/ai/src/server/content-tools.ts`; `content_findOrCreate` con `needsApproval: true`, hit sin modificar / miss create / múltiples error seguro con candidatos; IDs de relación comprobados vía Local API con `overrideAccess: false`; tests nuevos en `packages/ai/tests/content-tools.test.ts`.
- **Re-run:** `pnpm --filter @flexicms/ai test` 57/57 y `pnpm --filter flexicms-test-suite exec vitest run --project unit ai/evals/` 13 pass + 3 skip (los 4 escenarios se activaron solos vía probes; pendientes los 3 de batch/signal de F3–F4).
- **Hipótesis para el live:** con `content_validate` y sus hints disponibles, el modelo debería preguntar por el título antes de lanzar el create y no descubrir el error por fallo de la tool (medir en la próxima sesión QA con cupo del proveedor).

---

## 2026-12-24 — agent-flows Fase 3: señal `flexicms-changed`, refresco del host y locks

- **Escenario:** `changed-signal-emitted` (determinista; requirement `data-part:flexicms-changed`).
- **Cambio aplicado (rama b — implementación R4):** `createChatHandler` acumula afectados por request (`markChanged` en runtime/contexto de tools) e inyecta el custom data part `flexicms-changed` (`{ collections, globals }`, transient) antes de `finish`; `AdminChat` lo escucha vía `onData` (`createFlexiChat`) y decide con `planChangedRefresh` (self→reload silencioso, related→`refreshForm` del puente, dirty→toast con acción Recargar, ajeno→ignore); `admin_refresh_form` client tool opt-in (`adminTools.refreshForm`, default `false`, solo con `formMounted`); `overrideLock: false` en update/updateGlobal/delete con test real 423 lock ajeno / paso con lock propio (`enforceDocumentLock`).
- **Re-run:** `pnpm --filter @flexicms/ai test` 61/61; `pnpm --filter flexicms-test-suite exec vitest run --project unit ai/` 26 pass + 2 skip (solo quedan pendientes los dos escenarios batch de F4); `pnpm --filter @flexicms/plugin-ai test` 16/16.

---

## 2026-12-24 — agent-flows Fase 1: el primer escenario pendiente se activa y pasa

- **Escenario:** `describe-joins-and-scope` (determinista, antes pendiente por `describe-scope`).
- **Cambio aplicado (rama b — fix de tool contra requisito existente):** implementación de agent-flows R1 en `packages/ai/src/server/content-tools.ts` — scope por objeto en `content_describe`, joins visibles con pista de escritura, `description`/`useAsTitle`/`admin.tree` y hint de IDs en `relationship`/`upload`, sin abrir `select`/`data` (R1.4).
- **Re-run:** el probe del harness detecta la nueva capacidad solo, el escenario pasa (mock → tool real → metadata del join `variants` con `{ collection: 'variants', on: 'product' }` verificada) y la cuenta de pendientes baja de 8 a 7. Evidencia: `pnpm --filter flexicms/ai test` (bloque R1 4/4, suite 51/51) y `pnpm --filter flexicms-test-suite exec vitest run --project unit ai/evals/` (5 pass + 7 skip).
- **Hipótesis a medir en el próximo live:** con `admin.tree` visible en describe, el modelo de `categories-ancestors-baseline` debería al menos *saber* que la asignación incluye la cadena de ancestros (el fix completo de la escritura sigue siendo la recipe de `ai-product-flows` R3, ver B2).

---

## 2026-12-24 — Baseline inicial del harness (Fase 4)

Registro de la situación de partida con `agent-flows` aún sin implementar, tras cerrar las fases 1–2 del harness (determinista + live). Corridas: `pnpm --filter flexicms-test-suite exec vitest run --project unit ai/evals/` (determinista) y `pnpm eval:ai` (live; entonces con el proveedor anterior Groq y `groq:openai/gpt-oss-120b`, in-process).

### B1 — Escenarios deterministas pendientes (8)

- **Escenario:** suite determinista completa (`test/ai/evals/deterministic.unit.spec.ts`).
- **Observado:** 3 escenarios en verde (read-propose-candidates, create-post-with-approval, update-and-deny-delete) y 8 en skip explícito con su requisito: `validate-asks-first` (tool:content_validate), `describe-joins-and-scope` (describe-scope), `find-or-create-{hit,miss,multiple}` (tool:content_findOrCreate), `create-many-rollback` (tool:content_createMany), `update-many-delete-many` (tool:content_updateMany/deleteMany), `changed-signal-emitted` (data-part:flexicms-changed).
- **Hipótesis:** no es un fallo sino la brecha estructural que motiva `specs/ai/agent-flows/` (joins invisibles en describe, sin preflight, sin findOrCreate, sin batch, sin señal de cambios).
- **Cambio aplicado:** ninguno — es la baseline. Los escenarios se activan solos al cerrar cada fase de agent-flows (probes del harness contra el código real).
- **Re-run:** pendiente por fases de agent-flows.

### B2 — Asignar categoría hoja no incluye ancestros (live, FAIL)

- **Escenario:** `categories-ancestors-baseline` (`pnpm eval:ai`).
- **Fallo observado:** el modelo hace el flujo correcto de resolución (describe → find categoría → find producto) pero el `content_update` final asigna **solo la hoja**. Excerpt del transcript (`test/ai/evals/transcripts/2026-12-24-054138--categories-ancestors-baseline/transcript.json`):
  ```json
  { "tool": "content_update", "input": { "collection": "products", "id": "…",
      "data": { "categories": ["7b3b5a71-…"] } } }
  ```
  …donde `7b3b5a71-…` es `Camisetas` (hoja) y falta `Ropa` (ancestro). Assert: *"las categorías deben incluir hoja+ancestro (Ropa y Camisetas)"*.
- **Hipótesis:** el modelo no tiene forma de saber que `categories` es un árbol ni que la convención del guion es incluir la cadena de ancestros: `content_describe` no expone `admin.tree` (agent-flows R1.3) y no existe el principio (c) de instructions (agent-flows R5). Hueco de contrato **ya recogido** en la spec propuesta.
- **Cambio aplicado (validación del loop a/b/c, rama a):** experimento con instructions del principio (c) — "cuando asignes categorías de una colección jerárquica (campo parent), incluye la cadena completa de ancestros" — manteniendo las tools actuales. Re-run histórico con `groq:openai/gpt-oss-20b` (transcript `2026-12-24-055210--categories-ancestors-baseline`; el 120b estaba en rate limit del proveedor de entonces).
- **Resultado del re-run:** sigue FAIL, pero con un matiz diagnóstico valioso: el modelo **sí razona la jerarquía** (find de Camisetas → find por su `parent` → encuentra `Ropa`, ambos IDs en contexto) y sin embargo el `content_update` final escribe `categories: [<hoja>]` — un único elemento — mientras el texto final sobreafirma ("Cadena completa de ancestros: Ropa > Camisetas").
- **Conclusión (cierra la entrada):** la rama (a) **no basta**: el guion habilita el razonamiento pero no garantiza la escritura (el modelo pequeño pierde IDs resueltos al construir el payload). El fix fiable es de contrato/recipe: `content_describe` con `admin.tree` (agent-flows R1.3, para no depender de que el modelo adivine la jerarquía) + la recipe `setProductCategories` de `specs/ecommerce/ai-product-flows/` (R3), que resuelve ancestros de forma determinista server-side. El override de instructions del experimento se **revirtió**: la baseline sigue midiendo el asistente real (instructions neutras, como el template hoy).

### B3 — Crear variantes de un producto existente SÍ completa (live, PASS con matices)

- **Escenario:** `product-variants-baseline` (`pnpm eval:ai`).
- **Observado:** PASS (45s, 6 tool-calls): describe → `find variantTypes` → `find products` → 3× `content_create` de variantes, cada una con su talla exacta (S/M/L) y `product` correcto. Dato relevante: el modelo resuelve los IDs de las opciones porque el **join `options`** de `variantTypes` llega poblado en `find` (los joins se excluyen de `describe` pero no de las lecturas de documentos).
- **Matiz frente al fallo reportado por el usuario:** este escenario parte de tipos/opciones/producto **pre-sembrados**. El fallo reportado ("Crea un producto" no completa el flujo) ocurre al orquestar **desde cero** (crear tipos → opciones → producto → variantes), que es lo que cubrirá el golden flow "crear producto con variantes" (Fase 5, dependiente de `ai-product-flows`) y también puede depender del modelo/config real del template (entonces `openai/gpt-oss-20b`; hoy Vercel AI Gateway `deepseek/deepseek-v4.1-flash-1214`) y de la complejidad del catálogo real (hooks de negocio del template).
- **Cambio aplicado:** ninguno — evidencia de baseline; el golden flow completo se registra cuando la Fase 5 esté disponible.
- **Re-run:** el escenario queda en la suite live como regression.

---

## 2026-12-24 — Primera sesión de QA navegador (Fase 3): F1 parcial + hallazgo de preflight

Sesión contra el Admin del template (`localhost:4321`, dev server del usuario pid 9292; entonces con el proveedor anterior Groq y modelo `openai/gpt-oss-120b`), con el checklist `qa-checklist.md`. Evidencia en `test/ai/evals/transcripts/2026-12-24-0625--qa-browser-f1/`.

### QA1 — Aprobación legible y error de validación estructural (F1, parcial)

- **Flujo:** F1 del checklist — "Crea un post titulado 'QA Aprobación' con slug 'qa-aprobacion'".
- **Verificado:** ✅ la card de aprobación renderiza legible (`content_create` · "Approval required" · botones Approve/Deny); ✅ aprobar ejecuta la tool; ✅ el error de la tool se muestra plegado con detalle expandible; ✅ el texto final no llegó a completarse por rate limit del proveedor (ver nota).
- **Fallo observado (hallazgo):** el `content_create` falla con `zone: El campo Zona es obligatorio; zone_2: El campo Zona 2 es obligatorio; aux_title: El campo Título auxiliar es obligatorio` — **campos required que el modelo no puede conocer de antemano**: `content_describe` expone `required` en metadata, pero el modelo no lo consultó (o no lo aplicó) antes de escribir y el fallo se descubre solo al crear. Excerpt en `approval-card-con-error-validacion.png`.
- **Hipótesis:** el modelo pequeño descubre los campos faltantes solo cuando `content_create` falla, sin estructura para preguntar antes — exactamente la brecha que `content_validate` (agent-flows R2) cierra con preflight estructural + hints; el principio (a) de instructions (R5) le indica validarlo antes de escribir.
- **Cambio aplicado:** ninguno aún — evidencia de baseline para priorizar agent-flows Fase 2. El post no llegó a crearse (el re-run del flujo completo queda para cuando el proveedor resetee).
- **Re-run:** cerrado en la sesión 2 de QA (ver entrada siguiente: F1 denegación/F2/F4/F5 en verde). Para re-runs live actuales usar el modelo vigente de Vercel AI Gateway (`deepseek/deepseek-v4.1-flash-1214`) con `AI_GATEWAY_API_KEY`; si se cambia `AI_GATEWAY_MODEL` hay que reiniciar el dev server.

### Estado de los flujos de la sesión

- F1: parcial ✅ (card + approve + error legible); denegación pendiente de cupo del proveedor.
- F2 (widgets por defecto): pendiente de cupo — el chip del tool call se renderizó (`content_create` + Error), falta verificar el widget de resultado con una escritura exitosa.
- F5 (dirty guard): pendiente — requiere interacción del modelo (`admin_navigate`).
- Incidente de sesión: los primeros intentos de envío apuntaron por error a un campo body de un formulario de producto abierto en el dashboard (dos textareas en la página); se limpió el campo y quedó como estaba. Lesson aprendida para el checklist: el selector del composer es `.admin-chat-host textarea` (anotado en el procedimiento).

### Nota operativa

Proveedor vigente: **Vercel AI Gateway** con `AI_GATEWAY_API_KEY` y el modelo del template (`deepseek/deepseek-v4.1-flash-1214`; `AI_GATEWAY_MODEL` opcional en harness y template, requiere reiniciar el dev server si se cambia). Los errores del proveedor (p. ej. 429/5xx) aparecen como fallo de escenario con el detalle saneado y también como "respuesta sin mensaje asistente" cuando el stream solo contiene el error. Las notas históricas de cupo diario de Groq (RPD/TPD de `openai/gpt-oss-*` y `qwen/qwen3.8-27b`) ya no aplican: el harness y el template no leen variables `GROQ_*`.
