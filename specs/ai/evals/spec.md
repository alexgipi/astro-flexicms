# Spec Evals del asistente AI — harness de evaluación e iteración

- **Referencia:** Vercel AI SDK v7 (`ai/test` con `MockLanguageModel`, UI message stream) y la Local API de FlexiCMS (`specs/local-api/`) para seeds y asserts.
- **Ámbito:** harness para probar e iterar el comportamiento del agente: contract tests deterministas (CI, sin API key), live evals con modelo real (opt-in por env), QA visual con la extensión de navegador y protocolo de retroalimentación hacia las specs. No implementa features del asistente: las evalúan las specs que cubre (`agent-flows`, `ecommerce/ai-product-flows`, y regression de `predefined-tools`).
- **Última actualización:** 2026-12-25
- **Estado:** ✅ Implementada y verificada (R1–R5, 2026-12-25): harness determinista (19 pass + 1 skip), live `pnpm eval:ai` **15/15** con Vercel AI Gateway (`deepseek/deepseek-v4.1-flash-1214`) en memory y en **PostgreSQL real** (`EVAL_DATABASE_URL`, base desechable por escenario); golden flows de producto con `fixture: 'template'` + `tools: productTools`, QA navegador en 4 sesiones (checklist F1–F6, incluida selectividad F3 en vista ajena y golden flows completos en navegador) y meta-tests con paridad core/template; protocolo de iteración con baseline y loop a/b/c aplicado y documentado en `qa-log.md`.
- **Depende de:** [`predefined-tools`](../predefined-tools/), [`agent-flows`](../agent-flows/) (sus tools son el objeto evaluado), [`../../ecommerce/ai-product-flows/`](../../ecommerce/ai-product-flows/) (golden flows de producto), [`../../local-api/`](../../local-api/) (seeds/asserts), `templates/basic` (modelo/config evaluados).
- **Relacionado:** patrón live-test del repo (`DATABASE_URL`/`MONGO_URI` opt-in), `docs-flexicms/ai/`.

## Contexto y decisiones

Hoy no existe infraestructura de evaluación del agente: `packages/ai/tests/` y `test/ai/` cubren contratos de tools sin modelo en el loop, y el comportamiento conversacional real (¿pregunta lo que falta?, ¿propone opciones?, ¿encadena joins?) solo se comprueba a mano, sin baseline ni forma de medir si un cambio mejora o empeora.

Decisiones explícitas:

- **Dos niveles complementarios:** determinista (CI, sin red ni API key, modelo mock del SDK) y live (opt-in con `AI_GATEWAY_API_KEY`, mismo patrón que el resto de live tests del repo). Ninguna gatea el CI por defecto.
- **Fundación AI SDK:** los contract tests usan `MockLanguageModel` de `ai/test` para scriptear secuencias de tool-calls — no se construye un servidor de chat falso casero. La instrucción de cargar la skill `ai-sdk` del harness (y contrastar con `migrate-ai-sdk-v6-to-v7` ante discrepancias) vive como primera tarea de cada fase en `tasks.md`.
- **Sin LLM-as-judge en V1:** la rúbrica conversacional es semiautomática (checks documentados por escenario, evaluados sobre el transcript), para no depender de otro modelo para juzgar al modelo.
- **Live evals in-process:** corren en vitest contra una instancia FlexiCMS con adapter memory fixture y el modelo real configurado en `templates/basic` (Vercel AI Gateway, default `deepseek/deepseek-v4.1-flash-1214`); no requieren dev server. Los golden flows de producto viven junto al resto de suites del template (patrón `pnpm run test:product-variations`).
- **QA navegador como procedimiento reproducible:** la extensión de navegador del harness (browse) permite a cualquier agente QA ejecutar los flujos reales del Admin (aprobaciones, widgets, refresco del formulario) y capturar evidencia; se documenta como checklist.
- **Protocolo de iteración:** formaliza la cultura de enmiendas del repo (precedente: `live-preview` documenta enmiendas fechadas R3.4/R4–R6/R5.1 nacidas de QA). El log de hallazgos es el "diario"; las specs reciben **enmiendas destiladas y fechadas con evidencia**, nunca rewrites silenciosos.

## Requisitos

### R1 — Contract tests deterministas (CI, sin API key)

- **R1.1** Infra: escenarios scripteados con `MockLanguageModel` (`ai/test`) que emiten secuencias de tool-calls y outputs; corren en vitest bajo `test/ai/evals/` como parte de la suite central, sin red, sin `AI_GATEWAY_API_KEY`, con adapter memory fixture y seeds idempotentes vía Local API.
- **R1.2** Escenarios mínimos que cubren el contrato de `agent-flows`: describe→validate→pregunta antes de escribir; findOrCreate hit/miss/múltiples; `content_createMany` con rollback transaccional; `content_updateMany`/`content_deleteMany` explícitos (sin `where`); emisión del data part `flexicms-changed` por cada escritura; invocación del refresco del host solo en vistas afectadas; dirty no machacado.
- **R1.3** Determinismo: sin reloj real ni aleatoriedad; los transcripts esperados de tool-calls se declaran como datos del escenario.

### R2 — Live evals opt-in con modelo real

- **R2.1** Runner `pnpm eval:ai` (script del repo) que ejecuta los escenarios live; las suites live se **skipean sin `AI_GATEWAY_API_KEY`** (patrón live-test del repo) y corren in-process contra una instancia FlexiCMS con adapter memory y el modelo configurado del asistente en `templates/basic` (Vercel AI Gateway; `AI_GATEWAY_MODEL` opcional). *(Enmienda 2026-12-25, aditiva:)* backend real opt-in con `EVAL_DATABASE_URL` → cada escenario usa una base PostgreSQL desechable (`flexicms_eval_<id>`, creada/eliminada por escenario) con el adapter transaccional real; sin la variable se mantiene memory (default hermético/CI). El resumen `last-run.json` registra `database: 'memory' | 'postgres'`.
- **R2.2** Escenarios como datos: nombre, seed idempotente (Local API), turnos de usuario, asserts de estado final (vía Local API con usuario fixture), rúbrica conversacional y restauración post-escenario. Escenarios core en `test/ai/evals/scenarios/`; golden flows de producto junto al resto de suites del template.
- **R2.3** Golden flows V1: "crear producto con variantes" (el flujo completo del guion: variable? → tipos → opciones → combinaciones → existencias), "añadir opción a un tipo existente", "asignar categorías con ancestros" y "eliminar variante sin existencias".
- **R2.4** Asserts de estado final por Local API: documentos esperados (producto con `variantTypes`, N `variants` con combinaciones exactas, sin duplicados `combinationKey`), con usuario fixture y restauración post-escenario.
- **R2.5** Rúbrica conversacional semiautomática: checks documentados por escenario (preguntó antes de crear, propuso candidatos existentes, confirmó antes de borrar, distinguió "sin existencias" de "nunca existió") evaluados sobre el transcript; sin LLM-judge en V1.
- **R2.6** Transcripts completos (mensajes, tool-calls con input/output, aprobaciones) persistidos bajo `test/ai/evals/transcripts/` (ignorados por git) para diffing entre iteraciones.
- **R2.7** Salida: pass/fail por escenario + resumen con duración y número de tool-calls; el exit code no gatea el CI por defecto.

### R3 — QA visual con navegador

- **R3.1** `specs/ai/evals/qa-checklist.md`: flujos manuales con pasos concretos — aprobaciones renderizadas legibles (tabla por doc en batches), widgets por defecto, refresco del formulario sin reload, dirty protegido con toast, dirty guard de navegación.
- **R3.2** Procedimiento reproducible vía la extensión de navegador del harness (login en el Admin, abrir el chat, ejecutar los pasos del checklist, capturar evidencia junto a los transcripts) utilizable por cualquier agente QA o humano.
- **R3.3** Cada sesión de QA referencia sus capturas/transcripts desde el log de hallazgos (R4.2).

### R4 — Protocolo de iteración y retroalimentación

- **R4.1** Loop por sesión: correr escenario (live o navegador) → capturar transcript → diagnosticar → aplicar el **cambio más pequeño viable** en este orden: (a) ajuste de instructions/texto del asistente (sin cambio de contrato), (b) fix de tool contra un requisito existente, (c) hueco real de contrato → **enmienda fechada** en la spec afectada. Re-correr el escenario y confirmar mejora antes de cerrar la entrada.
- **R4.2** Log de hallazgos `specs/ai/evals/qa-log.md` con entradas datadas: fecha, escenario, fallo observado (excerpt del transcript), hipótesis, cambio aplicado (a/b/c), resultado del re-run.
- **R4.3** Guardrails de enmienda: aditivas, con fecha y evidencia; al cerrar fase se actualizan en el mismo commit `spec.md` (DoD), `plan.md`/`tasks.md` (Estado) y `specs/README.md` (reglas de `AGENTS.md`); el texto literal de instructions no es contrato (paridad con `agent-flows` R5.2).
- **R4.4** Las `tasks.md` de las specs evaluadas incluyen fases de iteración explícitas que referencian este protocolo (p. ej. "refinar instructions hasta que el golden scenario pase en navegador").

### R5 — Verificación del propio harness (meta)

- **R5.1** Meta-tests: smoke del runner con un escenario mínimo, idempotencia de seeds (dos corridas consecutivas sin drift), skip sin env y paridad de escenarios core/template.
- **R5.2** El harness queda documentado (`docs-flexicms/ai/evals.md` o sección del índice de docs AI): cómo correr cada nivel, cómo se escribe un escenario y cómo se aplica el protocolo de iteración.

## Definition of Done

- [x] R1: contract tests deterministas con `MockLanguageModel`/`MockLanguageModelV4` corriendo en la suite central sin API key. *Evidencia: `test/ai/evals/deterministic.unit.spec.ts` + `harness/` (proyecto `unit`, 19 pass + 1 skip de resumen) y meta-tests en `harness.meta.unit.spec.ts` (8/8: smoke, idempotencia, skip sin env, modelo, registro, backend memory/postgres, paridad delete del template y paridad core/template).*
- [x] R2: runner `pnpm eval:ai` con golden flows live opt-in (`AI_GATEWAY_API_KEY`), seeds idempotentes, asserts de estado final, rúbrica semiautomática y transcripts persistidos. *Evidencia: `harness/live-runner.ts`, `harness/transcripts.ts`, escenarios core + `test/ai/evals/scenarios/product-golden.scenario.ts` (4 golden flows con `fixture: 'template'`, `tools: productTools` e instructions del template); `pnpm eval:ai` live **15/15** en memory y **15/15 en PostgreSQL real** con `EVAL_DATABASE_URL` (Vercel AI Gateway `deepseek/deepseek-v4.1-flash-1214`, `test/ai/evals/transcripts/last-run.json` con `database: "postgres"`, corrida 2026-12-25). La corrida PG descubrió y cerró dos bugs reales: pool máximo insuficiente para batches concurrentes en el fixture y lecturas/validaciones anidadas sin visibilidad de escrituras no confirmadas dentro de transacción (`operationDb`/req de hooks en `packages/core/src/local-api/operations.ts` y `product-variations.ts`); `content_validate` de update parcial alineado con la Local API.*
- [x] R3: `qa-checklist.md` con flujos manuales y procedimiento reproducible de navegador con evidencia capturada. *Evidencia: checklist F1–F6 completo (F3 selectividad marcada el 2026-12-25) y 4 sesiones en `qa-log.md`; sesión 4 (2026-12-25) con capturas en `test/ai/evals/transcripts/2026-12-25-1102--qa-browser-ai-golden-f3/`: F3 vista ajena (dirty preservado + sin toast/reload), golden flow completo desde cero (producto → opciones → 3 variantes → inventario), añadir opción XXL y borrar variante S sin stock distinguiendo XL nunca existió; hallazgo de `contentTools.delete` ausente en el template corregido y re-verificado en navegador.*
- [x] R4: `qa-log.md` operativo con el loop a/b/c, baseline registrada y guardrails de enmienda respetando las reglas de `AGENTS.md`. *Evidencia: `qa-log.md` 2026-12-24 — B1 (pendientes), B2 (FAIL ancestros + experimento rama (a) con conclusión recipe/contrato), B3 (PASS matizado), sesión 3/live re-run y sesión 4 2026-12-25 (ramas b/c: `delete: true` en template, visibilidad transaccional PG, update parcial de `content_validate`) con re-runs en PASS.*
- [x] R5: meta-tests del harness y documentación de uso en verde. *Evidencia: `harness.meta.unit.spec.ts` **8/8** (smoke, idempotencia, skip sin env, modelo, registro, backend memory/postgres, paridad delete del template, paridad core/template con fixture template/hooks/recipes/guion); `docs-flexicms/ai/evals.md` actualizado con modo PostgreSQL real y `docs-flexicms/ai/product-flows.md` publicado.*

## Fuera de alcance

- LLM-as-judge automático de la rúbrica (candidato V2).
- Playwright E2E del chat (diferido; el QA navegador cubre la necesidad en V1).
- Métricas de fatiga de aprobaciones y scorecard por modelo (candidatos registrados también en `agent-flows`).
- Escenario "documento abierto" anclado a `admin_read_view_context` (candidato).
- CI gating con live evals (siguen opt-in).
