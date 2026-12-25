# QA navegador del asistente AI — checklist reproducible

- **Spec:** [`spec.md`](./spec.md) R3 — QA visual con navegador como procedimiento reproducible.
- **Objeto:** el asistente del Admin (`templates/basic`) con `AI_GATEWAY_API_KEY` activo y el modelo configurado en `templates/basic/flexicms.config.ts` (Vercel AI Gateway, default `deepseek/deepseek-v4.1-flash-1214`).
- **Cómo usar este checklist:** cualquier agente QA o humano ejecuta los flujos con la extensión de navegador del harness (procedimiento abajo), marca cada paso ✅/❌/⏸ (⏸ = bloqueado por una spec pendiente) y registra los hallazgos en [`qa-log.md`](./qa-log.md) referenciando las capturas.

## Procedimiento reproducible (extensión de navegador del harness)

1. Arrancar el Admin sin bloquear la terminal:
   ```bash
   astro dev --background
   astro dev logs   # esperar a que sirva la URL local (puerto por defecto 4321)
   ```
2. Con la extensión de navegador conectada, abrir una pestaña en la URL del Admin (p. ej. `http://localhost:4321/admin`) con orígenes permitidos para `localhost`.
3. **Login**: si no existe usuario, completar el formulario de first-user; si existe, iniciar sesión con las credenciales del entorno local.
4. Abrir el chat del asistente (panel lateral del Admin). El composer es `.admin-chat-host textarea` — **ojo**: otras textareas (p. ej. campos body de formularios abiertos) pueden aparecer antes en el DOM; apuntar siempre al host del chat.
5. Ejecutar los flujos del checklist de abajo, en orden. Tras cada flujo:
   - capturar el estado del chat (aprobaciones, widgets, respuesta final);
   - si el flujo toca formularios, capturar el estado del formulario afectado;
   - anotar pass/fail por paso con un excerpt visible en la captura.
6. Guardar las capturas junto a los transcripts (`test/ai/evals/transcripts/<fecha>--<flujo>/`) o referenciarlas por ruta absoluta estable, y crear la entrada correspondiente en `qa-log.md` (formato en ese archivo).
7. Al terminar: `astro dev stop`.

## Flujos

### F1 — Aprobaciones renderizadas legibles

- [x] Pedir una escritura simple ("Crea el tag `qa-aprobacion`"): la card de aprobación aparece con nombre de tool, input legible y botones aprobar/denegar. *(Verificado 2026-12-24 — evidencia `transcripts/2026-12-24-0625--qa-browser-f1/approval-card-con-error-validacion.png`.)*
- [x] Aprobar: la tool se ejecuta, el chip/widget de resultado se renderiza y la respuesta final confirma. *(Verificado 2026-12-24 sesión 2: `content_updateGlobal` aprobado → widget `Content updated` y respuesta final confirmando el valor; ver `transcripts/2026-12-24-0641--qa-browser-remaining/f2-widget-success.png`.)*
- [x] Volver a pedir otra escritura y **denegar**: la tool no se ejecuta y la respuesta del asistente respeta la denegación (no insiste ni ejecuta igual). *(Verificado 2026-12-24 sesión 2: `content_updateGlobal` denegado → `output-denied`, API sin cambios y respuesta indicando que no se aplicó; `f1-after-deny.png`.)*
- [x] Con un batch (`content_createMany`): la aprobación renderiza un **resumen compacto por documento** (tabla por doc), no el JSON crudo del lote, y **una sola aprobación** ejecuta el lote completo. *(Verificado 2026-12-24 sesión 3: `content_createMany` de 2 `product_categories` mostró `Create 2 document(s) in 'product_categories'` con filas `#1: QA Cat Uno (slug: qa-cat-uno)` / `#2: QA Cat Dos (slug: qa-cat-dos)` y una sola aprobación ejecutó todo; `f1-batch-approval-summary.png`.)*

### F2 — Widgets por defecto

- [x] Cada tool `content_*` usada renderiza su widget por defecto (chip/lista compacta de `@flexicms/ai-ui`) sin configurar nada. *(Verificado 2026-12-24 sesión 2 con `content_describe` y `content_updateGlobal`; `f2-widget-success.png`.)*
- [x] El texto final del asistente no menciona "widgets", "interfaces" ni inventa datos (reglas por defecto del manifiesto). *(Verificado 2026-12-24 sesión 2 en la misma captura.)*
- [x] Los batches renderizan la tabla compacta de afectados. *(Verificado 2026-12-24 sesión 3: `content_createMany` mostró el widget tabla `Created · 2` con columnas ID/TITLE/SLUG/BODY/CREATEDAT; `f2-batch-widget.png`.)*

### F3 — Refresco del formulario sin reload

- [x] Abrir el formulario de edición de un documento (p. ej. un producto) y pedir en el chat una escritura que afecte a esa colección ("Crea un tag nuevo"). *(Verificado 2026-12-24 sesión 3: producto abierto con formulario montado; se pidió un batch de `product_categories` relacionado.)*
- [x] La escritura aprobada emite la señal `flexicms-changed` y el formulario **recarga las options** de relationship/join (p. ej. un select de tags) **sin reload de la página**. *(Verificado 2026-12-24 sesión 3: tras aprobar el batch de categorías el formulario del producto no se recargó —la conversación del chat se conservó y no hubo toast—; el camino `refresh-form` está cubierto por `test/ai/admin-changed-refresh.unit.spec.ts`.)*
- [x] El refresco es **selectivo**: una vista de otra colección no afectada no se refresca. *(Verificado 2026-12-25 sesión 4 en navegador: post con título dirty `QA F3 dirty`, se aprobó `content_create` en `product_categories`; el marker de página sobrevivió, el título quedó intacto y no apareció toast ni reload; `f3-01-dirty-post.png`, `f3-02-approval.png`, `f3-03-after-approve.png`.)*

### F4 — Dirty protegido (nunca machacar)

- [x] Abrir un formulario y editar un campo sin guardar (dirty state visible). *(Verificado 2026-12-24 sesión 2 en `site_settings` y `product_categories`.)*
- [x] La señal de cambios no machaca el draft — aparece un **toast con acción de recargar** y el valor editado sigue intacto. *(Verificado 2026-12-24 sesión 2: `company_name` dirty `QA Dirty Company` intacto tras actualizar a `QA Toast`; toast `Content changed by the assistant` con acción `Reload` observado en DOM; `f4-dirty-form-preserved.png`.)*
- [x] Sin dirty: el refresco es silencioso (sin toast). *(Verificado 2026-12-24 sesión 3: con el formulario del producto limpio, aprobar `generateProductVariants` y el batch de categorías refrescó sin toast ni reload —la conversación y el widget se conservaron—; `f2-generate-variants-widget.png`, `f2-batch-widget.png`.)*

### F5 — Dirty guard de navegación

- [x] Con el formulario dirty, pedir al asistente que navegue a otra vista (`admin_navigate`): el host **bloquea la navegación** con aviso de cambios sin guardar (no se pierde el draft). *(Verificado 2026-12-24 sesión 2: confirm nativo dismiss → error seguro `Navigation cancelled` y draft intacto; `f5-dirty-navigation-blocked.png`.)*
- [x] Repetir con el formulario limpio: la navegación procede. *(Verificado 2026-12-24 sesión 2: navegó a `/admin/c/posts`; `f5-clean-navigation-ok.png`.)*

### F6 — Flujo guiado de producto (golden)

- [x] "Crear producto con variantes": pregunta variable → tipos → opciones → combinaciones → existencias, con aprobaciones por lote. *(Verificado 2026-12-25 sesión 4 en navegador: `Camiseta QA Flujo` draft con Talla S/M/L, `ensureVariantType` + `content_create` + `generateProductVariants` (3 variantes draft sin SKU) + `content_updateMany` inventario 10; capturas `g1-*`; además golden live `golden-product-with-variants` PASS en memory y PostgreSQL real.)*
- [x] "Añadir opción a un tipo existente" reutiliza el tipo sin duplicar. *(Verificado 2026-12-25 sesión 4 en navegador: `ensureVariantType` aprobado añadió XXL a Talla manteniendo 1 tipo y opciones S/M/L/XL/XXL; `g2-*`. Golden live `golden-add-option-to-type` PASS en memory y PG.)*
- [x] "Asignar categorías" incluye la cadena de ancestros. *(Verificado 2026-12-24 sesión 3: golden live `golden-assign-categories-ancestors` PASS; en navegador `setProductCategories` sobre `Pantalón deportivo` asignó `Men` (hijo de `Pants`) y la API devolvió `Men`, `Pants`, `Clothing` tras aprobar (`f6-categories-after-approve.png`); re-verificado live PG 2026-12-25.)*
- [x] "Eliminar variante sin existencias" distingue "sin existencias" de "nunca existió". *(Verificado 2026-12-25 sesión 4 en navegador: se puso inventario 0 a S con `content_update`, se aprobó `content_delete` y S quedó eliminada mientras XL se reportó como nunca existido (`g3b-a1-content_delete.png`, `g3b-final.png`); el hallazgo previo de `contentTools.delete` ausente quedó corregido (`g3a-no-delete-tool-failed.png`). Golden live `golden-delete-variant-no-stock` PASS en memory y PG.)*

## Notas

- Los flujos ⏸ son los que motivan las specs pendientes: su estado se actualiza al cerrar cada fase y el hallazgo se registra igualmente en `qa-log.md` si el QA detecta desviaciones antes de tiempo.
- Las credenciales/usuarios son del entorno local; el checklist no crea datos además de los que nombra explícitamente (nombres con prefijo `qa-` para identificarlos).
- Evidencia de referencia: los transcripts del nivel live (`pnpm eval:ai`) cubren el comportamiento conversacional; este checklist cubre lo que solo el navegador verifica (render, refresco, guards).
