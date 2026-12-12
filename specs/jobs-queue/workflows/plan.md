# Plan Jobs Queue — Workflows — FlexiCMS

- **Última actualización:** 2026-12-12 (cierre del tipado generado R10)
- **Estado:** ✅ Fases 1–6 completas. Fase 1 cerrada (contrato, validación, tipado del handler vía `defineWorkflow` e invokers tipados en compile-time con el registro explícito — decisión D6). Fases 2–4 por el runner (`packages/core/src/jobs/runner.ts`, `../queues/` F1); F5 (concurrency) operativa con exclusión en el runner. F6 cerrada con las best practices publicadas en `docs-flexicms/jobs-queue/workflows.md` (§ Workflow best practices). El `.d.ts` con `interfaceName` se cerró el 2026-12-12 con `../../typescript/generating-types/` R10 (interfaces en `flexicms-types.ts`, decisión D5).
- **Referencia:** `../../../docs/jobs-queue/workflows.mdx`
- **Depende de:** `../tasks/spec.md` (motor de tasks/reintentos), `../jobs/spec.md` (JobDoc/taskStatus)

## Estado actual

- `WorkflowConfig` existe y está tipado en `JobsConfig.workflows` (`packages/core/src/flexi/types.ts`, genérico en el input del handler); `defineWorkflow` (`packages/core/src/jobs/define.ts`) tipa el handler desde `inputSchema` en compile-time (paridad con `defineTask` de tasks F2). Evidencia: `typedWorkflow` en `test/jobs-queue/tasks.typing.unit.spec.ts`.
- La validación de slugs/schemas/`queue`/`schedule` corre en `validateJobsConfig` (F1 de tasks, compartida); test de slug workflow∪task en `config-validation.unit.spec.ts`.
- `flexicms.jobs.queue` (`packages/core/src/jobs/operations.ts`) aplica el default de `queue` con precedencia caller > `workflow.queue` > `'default'`, y computa `concurrencyKey` con `supersedes` (R7) — evidencia en `test/jobs-queue/jobs.int.spec.ts`.
- El motor de reintentos que exige la reanudación (R3) se define en `../tasks/plan.md` F4 (D5: el motor es del job); esta spec lo consume para secuencias de varios tasks. Aún no existe runtime de workflows (F2).
- `taskStatus` se persiste en la colección interna `flexicms_jobs` (`../jobs/`, F1 completa); esta spec define su contrato de uso.

## Enfoque

1. Tipar `WorkflowConfig` y validar en `validateConfig` (reutiliza F1 de `../tasks/`).
2. Runtime de workflow: el handler recibe `tasks`/`inlineTask` como invokers que:
   - buscan el task por slug en la config;
   - comprueban `job.taskStatus[slug][taskId].complete` → devuelven el output cacheado sin ejecutar;
   - si no está completo → validan input, ejecutan el handler, persisten `input`/`output`/`complete`/`totalTried`.
3. El fallo de un task propaga el error al workflow: el job vuelve a cola si quedan reintentos (del task o heredados del workflow).
4. Concurrency: `concurrencyKey` calculada al encolar (en `../jobs/`) y respetada al ejecutar (en `../queues/`); esta spec define el contrato y la flag `enableConcurrencyControl`.

## Decisiones

- **D1 — La reanudación es cacheo por `(slug, taskId)`:** sin snapshots del handler. Es el diseño de Payload y evita análisis de flujo: re-ejecutar el handler idempotente y saltar los tasks completados.
- **D2 — `taskId` es responsabilidad del autor:** el contrato exige estabilidad (R2) y se documenta con el ejemplo de Payload (ids descriptivos); no se genera automáticamente.
- **D3 — Concurrency repartida entre specs:** cálculo de key + `supersedes` al encolar (`../jobs/`), exclusión al ejecutar (`../queues/`), contrato y flag aquí. Evita duplicar lógica en tres sitios.
- **D4 — `supersedes` borra solo pending:** un job `processing: true` nunca se elimina al encolar otro (evita dejar la key "liberada" con el job aún corriendo).
- **D5 — Workflows sin `outputSchema`:** parity con Payload; el resultado del workflow son los outputs de sus tasks, visibles vía `job.taskStatus`.
- **D6 — Invokers tipados por registro explícito, no por codegen:** Payload tipa `tasks.<slug>` con los tipos generados de la config; sin generación de tipos (diferida, `../../local-api/spec.md` L36), el registry llega como **segundo argumento** de `defineWorkflow`/`defineTask` (`packages/core/src/jobs/define.ts`) — se pasa el mismo array (o selección) registrado en `jobs.tasks` y `TaskInvokers` (`flexi/types.ts`) deriva input/output por slug. Sin registro: firma permissiva (cualquier slug, `any`), igual que la degradación de R9. La generación `.d.ts` no cambia este contrato, solo lo automatiza.

## Riesgos

- Handlers de workflow no idempotentes (lógica alrededor de las llamadas a tasks) se re-ejecutan en cada reintento: el cacheo solo cubre los tasks. Documentar como en Payload ("la función entera re-corre, los completados devuelven cache").
- Efectos secundarios no awaited dentro del handler del workflow pueden ordenarse de forma no determinista — documentar que todo `tasks.<slug>` es `await` obligatorio.
- `enableConcurrencyControl` añade una columna indexada a la colección interna: coordinar con `ensureSchema` y el diff de migraciones (`packages/core/src/collections.ts`), que hoy no contempla colecciones internas.
- La exclusión por key en el runner (R7) puede morir de hambre si un job largo bloquea la key: aceptado por diseño (Payload igual); `supersedes` es la válvula de escape documentada.

## Orden sugerido

1. `../tasks/` F1–F4 (contrato + motor de reintentos) ✔ necesario
2. `../jobs/` F1 (JobDoc/taskStatus persistidos)
3. Esta spec completa
4. Concurrency runner-side en `../queues/` (consume R7)
