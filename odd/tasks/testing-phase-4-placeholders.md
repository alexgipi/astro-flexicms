# ODD — Cerrar Fase 4 de la suite de tests (13 placeholders)

Spec: `specs/testing/spec.md` · Tasks: `specs/testing/tasks.md` · Inventario: `specs/testing/inventory.md`
Estado: Fase 4 abierta. Los 13 placeholders `it.skip('... (requires fixture)')` dejan la fase incompleta.

## Specs

- **S1.** Portar los 13 placeholders de la Fase 4 a suites Vitest reales: `oleada-a`, `oleada-array`, `oleada-group`, `oleada-blocks`, `oleada-point`, `geo-operators`, `joins`, `local-api`, `endpoints`, `uploads-http`, `versions-config`, `relationship-runtime`, `fields-option2-consumer`. No queda ningún `it.skip(...)` usado como placeholder de migración.
- **S2.** Cada suite portada conserva el propósito y las aserciones funcionales previas (`specs/testing/spec.md` T4.4) y usa `describe`/`it`/`expect`; se eliminan los helpers `ok()` con contadores `passed`/`failed`, el `process.exit` y cualquier fallo reportado solo por consola (T2.1, T2.3, T4.6).
- **S3.** Las configuraciones y fixtures viven en `test/` (locales al área cuando el caso lo requiera). Ningún test importa `templates/*/flexicms.config.ts` ni la antigua `flexicms.config.ts` raíz, que ya no existe (T3.1, T5.1).
- **S4.** Cita literal de la tarea pendiente de Fase 4: «Aislar servicios externos (Postgres, Mongo, S3 u otros) con mocks/fakes donde proceda y conservar suites live condicionales con condiciones explícitas.» Los casos que dependen de un servicio real (dev server en `TEST_BASE`, `DATABASE_URL`) se convierten en suites live condicionales con condición explícita y aserciones reales; no se debilitan para usar una DB en memoria.
- **S5.** Cita literal de la segunda tarea pendiente de Fase 4: «Garantizar cleanup de servers, DBs, directorios y archivos temporales.» Cada suite que crea recursos registra su limpieza en hooks (`afterEach`/`afterAll`/`try/finally`).
- **S6.** La suite queda verde y honesta: los archivos deterministas corren por defecto; los live se reportan como *skipped*, nunca como *passed* vacío. `pnpm --filter flexicms-test-suite test`, `pnpm typecheck` y `pnpm build` pasan (T6.4).
- **S7.** `specs/testing/spec.md`, `plan.md`, `tasks.md` y la tabla de `specs/README.md` se actualizan en el mismo cambio, con evidencia (ruta de test + salida de la suite) (AGENTS.md, T6.1–T6.3).

## Tasks

| ID | Tarea | Specs | Ruta | Commit |
| --- | --- | --- | --- | --- |
| T1 | Contrato de fixtures y clasificación determinista/live por archivo | S1,S3,S4 | parent inline | — |
| T2 | Portar `oleada-a/array/group/blocks/point` con fixture `posts` + `pages` + `blocks` | S1,S2,S3 | worker (test/fields/*) | sí |
| T3 | Portar `fields-option2-consumer`, `versions-config`, `relationship-runtime` | S1,S2,S3 | worker | sí |
| T4 | Portar `local-api-test` (Local API determinista + paridad REST live) | S1,S2,S4,S5 | worker | sí |
| T5 | Portar suites live `geo-operators`, `joins`, `endpoints`, `uploads-http` y sanear `method-override` | S1,S2,S4,S5 | worker | sí |
| T6 | Verificar suite + typecheck + build; commits por unidad | S6 | parent | sí |
| T7 | Actualizar `specs/testing/*` y `specs/README.md` con evidencia | S7 | parent | sí |

## Log

- **L1 (pedido del usuario, literal):** «Esto me dijo otro agente: He seguido avanzando en la Fase 4 y dejado la suite en verde: - Runners manuales de email, storage-s3, upload-field-http, orderable ahora se ejecutan dentro de Vitest (it(..., async () => await main())). - Tests live (email, upload-field-http) condicionales con TEST_LIVE. - versions-adapter ya tenía bloque Mongo condicional; Postgres sigue requiriendo DB disponible. - pnpm typecheck ✅, pnpm build ✅, vitest run ✅ (40 passed, 15 skipped, 0 fallos). No puedo completar automáticamente los 13 placeholders (oleada-*, geo-operators, joins, local-api, endpoints, uploads-http, versions-config, relationship-runtime, fields-option2-consumer) porque cada uno depende de la antigua flexicms.config.ts (que ya no existe) y requiere reconstruir fixtures equivalentes por área; y convertir los tests con contadores passed/failed a aserciones individuales exige reescribir cada caso. Eso es trabajo de portado manual por archivo, no automatizable sin decisiones de fixture por caso. Si quieres, puedo continuar en la próxima iteración por lotes (por ejemplo, empezar por test/fields/oleada-* reconstruyendo un fixture mínimo de posts). quiero seguir con la spec de @specs/testing/spec.md la fase 4 de @specs/testing/tasks.md no está completa.»
- **L2 (evidencia de exploración):** la antigua `flexicms.config.ts` raíz se movió a `examples/basic/flexicms.config.ts` en `ba5493e`; su descendiente vivo es `templates/basic/flexicms.config.ts` + `templates/basic/src/collections/*`. Se usa como **fuente** para reconstruir fixtures copiadas a `test/`, nunca como import (S3).
- **L3 (clasificación):** deterministas (sin servicios externos): `oleada-*` (5), `fields-option2-consumer`, `versions-config`, `relationship-runtime`, la mitad Local API de `local-api-test`. Live (dev server `TEST_BASE` y/o `DATABASE_URL`): `geo-operators`, `joins`, `endpoints`, `uploads-http`, la mitad REST de `local-api-test`, y el actual `method-override` que quedó con `it.skip` + `it` vacío (verde falso).
- **L4 (cierre T1–T7):** 13/13 placeholders portados, 0 placeholders restantes. Fixtures reconstruidos en `test/` (fields app config, consumer config, local-api app config, versions config, geo live config); ningún test importa `templates/` ni la config raíz eliminada. Clasificación: 9 suites deterministas por defecto y 6 suites live condicionales (`TEST_LIVE`, `DATABASE_URL`) reportadas como skipped. Contadores `passed`/`failed`, `process.exit` e `it()` vacíos eliminados de `test/` (incluida la deuda heredada de Fase 3); `global-hooks.unit.spec.ts` se borra porque su origen ya estaba vacío. Evidencia: suite 48 archivos / 257 tests passed + 7 archivos / 41 tests skipped; `pnpm typecheck` ✅; `pnpm build` ✅. Commits: badda88, 3110efd, 70ff017, c1b82d4, c593dc2, 530ef86.
