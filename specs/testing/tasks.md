# Tasks — Suite de tests del monorepo FlexiCMS

Checklist de ejecución para `spec.md`.

- **Última actualización:** 2026-11-02
- **Estado:** Fases 1–6 completadas y verificadas.

## Fase 1 — Workspace y Vitest central (T1/T2)

- [x] Añadir `test` a `pnpm-workspace.yaml` sin cambiar el alcance de los globs existentes.
- [x] Crear `test/package.json` privado y declarar Vitest/paquetes workspace requeridos con `pnpm`.
- [x] Diseñar configuración central Vitest con proyectos unit, int y ssr, más setup y timeouts explícitos.
- [x] Definir discovery, excludes, setup, concurrencia y timeouts explícitos.
- [x] Definir comandos generales/selectivos en 	est/package.json y delegación 	est:suite* en la raíz.
- [x] Normalizar `test/fields` como ejemplo de fixture ficticio y aserciones Vitest bajo el proyecto `int`.
- [x] Verificar que config.ts no se descubre como test y que la suite pasa con pnpm --filter flexicms-test-suite test.

## Fase 2 — Inventario y fixtures (T3/T4/T6)

- [x] Inventariar cada archivo en `scripts/tests/`, `packages/core/tests/` y `packages/astro/tests/`, sus imports, recursos externos y comando actual.
- [x] Clasificar cada test como unitario, integración, HTTP, SSR/componente, test condicionado por servicio externo o herramienta no-test.
- [x] Registrar para cada test: origen, destino, imports de configuración legacy, recursos y nueva verificación.
- [x] Identificar helpers reutilizables (DB en memoria, init de instancia, HTTP/SSR, upload conformance, cleanup) y ubicarlos en `test/__helpers/` o área común.
- [x] Definir convenciones de nombres y criterios para fixtures por área.

## Fase 3 — Migrar `@flexicms/core` (T2–T5)

- [x] Trasladar todos los archivos de `packages/core/tests/` a `test/core/`, incluidos unit tests y helpers exclusivos de test.
- [x] Convertir tests a `describe`/`it`/`expect`, hooks Vitest y pruebas async deterministas.
- [x] Reemplazar contadores, funciones de test propias, `process.exit` y salida manual como mecanismo de fallo.
- [x] Separar suites unitarias de integración sin forzar inicialización CMS en tests puros.
- [x] Reemplazar imports legacy de `flexicms.config.ts` por configs específicas del caso o configs/fixtures compartidos cuando los escenarios sean realmente equivalentes.
- [x] Adaptar suite de conformidad de uploads como helper importable y ejecutar sus casos mediante Vitest.
- [x] Actualizar comandos usados por `pnpm test`/áreas para invocar Vitest central.
- [x] Verificar equivalencia de cobertura funcional contra los tests previos antes de retirar cada origen.

## Fase 4 — Migrar `@flexicms/astro` y `scripts/tests` (T2–T5)

- [x] Trasladar `packages/astro/tests/` a `test/astro/` y configurar SSR/Svelte/DOM requerido mediante el perfil Vitest correspondiente. Los 11 archivos corren sus checks dentro de un `it()` async del proyecto `ssr`.
- [x] Migrar `scripts/tests/` a `test/<area>/` según la clasificación; 19 de 19 migrados, sin placeholders (`it.skip` de migración eliminados).
- [x] Migrar todos los checks de `scripts/tests/` a `test/` con aserciones Vitest individuales; los casos que dependen de servicios reales quedan como suites live condicionales, no como placeholders.
- [x] Eliminar imports legacy de `flexicms.config.ts` de todos los archivos migrados: los fixtures de consumidor se reconstruyen en `test/` (`test/fields/fixtures/app-config.ts`, `test/fields/fixtures/consumer-config.ts`, `test/local-api/fixtures/app-config.ts`, `test/versions/fixtures/versions-config.ts`) y ningún test importa `templates/`.
- [x] Aislar servicios externos (Postgres, Mongo, S3 u otros) con mocks/fakes donde proceda y conservar suites live condicionales con condiciones explícitas: `TEST_LIVE` para dev server y `DATABASE_URL` para los operadores geo; el adapter en memoria cubre Local API, joins, versions, uploads y conformidad.
- [x] Garantizar cleanup de servers, DBs, directorios y archivos temporales: borrado de documentos en `try/finally`/`afterAll`, `mkdtemp`+`rm` en uploads y cierre de sesión en las suites live.
- [x] Sustituir los contadores `passed`/`failed`, el `process.exit` y los `it()` vacíos por aserciones `expect`/`assert` individuales en todos los tests migrados (Fase 3 incluida).
- [x] Eliminar `test/core/unit/global-hooks.unit.spec.ts`: sólo contenía un `it()` vacío y su origen (`packages/core/tests/global-hooks.test.ts`) ya estaba vacío; se documenta el hueco en `inventory.md` en lugar de inventar cobertura.

Evidencia original del cierre de Fase 4: `pnpm --filter flexicms-test-suite test` → 48 archivos / 257 tests passed, 7 archivos / 41 tests skipped por condición live; `pnpm typecheck` y `pnpm build` verdes. Al completar la Fase 5 se corrigió el skip condicional del adapter de Versions; ver resultado final de Fase 6 en `specs/testing/inventory.md`.

## Fase 5 — Retirada del sistema anterior (T4/T6)

- [x] Eliminar archivos de `packages/core/tests/` únicamente cuando sus reemplazos Vitest hayan pasado.
- [x] Eliminar archivos de `packages/astro/tests/` únicamente cuando sus reemplazos hayan pasado.
- [x] Eliminar de `scripts/tests/` los tests migrados; conservar herramientas de desarrollo ajenas a tests.
- [x] Eliminar scripts `test:*` obsoletos de paquetes/templates y convertir aliases root útiles al proyecto Vitest central.
- [x] Confirmar que no quedan comandos de tests migrados ejecutados directamente con `tsx`.
- [x] Actualizar `specs/README.md`, referencias de verificación en specs funcionales afectadas y documentación de desarrollo con comandos nuevos.

## Fase 6 — Cierre y regresión (T1–T6)

- [x] Ejecutar suite completa Vitest y comandos selectivos documentados (`pnpm test`, `pnpm test:fields:option2`, `pnpm test:versions:adapter`).
- [x] Confirmar que no quedan imports a la antigua config raíz y que los escenarios inicializan sus configs/fixtures de test sin depender de templates.
- [x] Confirmar el inventario completo origen→destino y resolver todo test no migrado con justificación.
- [x] Ejecutar `pnpm typecheck` y `pnpm build`.
- [x] Confirmar que `test/` no se incorpora a runtime/artefactos publicados y que paquetes de producto no dependen de Vitest.
- [x] Marcar el DoD y estados de spec/plan/tasks/README de forma consistente al cerrar cada fase.
