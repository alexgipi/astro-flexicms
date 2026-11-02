# Tasks — Suite de tests del monorepo FlexiCMS

Checklist de ejecución para `spec.md`.

- **Última actualización:** 2026-11-02
- **Estado:** Fases 1–3 completadas; Fase 4 en progreso.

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

- [x] Trasladar `packages/astro/tests/` a `test/astro/` y configurar SSR/Svelte/DOM requerido mediante el perfil Vitest correspondiente.
- [~] Migrar `scripts/tests/` a `test/<area>/` según la clasificación; 6 de 19 migrados, 13 pendientes por config legacy (requieren fixtures dedicados).
- [~] Convertir checks HTTP/endpoints, Local API, hooks, fields, geo, joins, orderable, uploads, versions y plugins a tests Vitest, preservando assertions. (6 de 19 migrados; 13 requieren fixtures).
- [~] Sustituir imports legacy de config por configuraciones de test específicas o compartidas por área cuando exista equivalencia real entre escenarios. (parcial: 6 scripts migrados, 13 pendientes).
- [ ] Aislar servicios externos (Postgres, Mongo, S3 u otros) con mocks/fakes donde proceda y conservar suites live condicionales con condiciones explícitas.
- [ ] Garantizar cleanup de servers, DBs, directorios y archivos temporales.

## Fase 5 — Retirada del sistema anterior (T4/T6)

- [ ] Eliminar archivos de `packages/core/tests/` únicamente cuando sus reemplazos Vitest hayan pasado.
- [ ] Eliminar archivos de `packages/astro/tests/` únicamente cuando sus reemplazos hayan pasado.
- [ ] Eliminar de `scripts/tests/` los tests migrados; conservar y documentar scripts que sean herramientas de desarrollo legítimas.
- [ ] Eliminar scripts `test:*` de paquetes y root obsoletos o convertirlos en alias del proyecto central cuando el nombre sea interfaz útil.
- [ ] Confirmar que no quedan comandos de tests migrados ejecutados directamente con `tsx`.
- [ ] Actualizar `specs/README.md`, referencias de verificación en specs funcionales afectadas y documentación de desarrollo con comandos nuevos.

## Fase 6 — Cierre y regresión (T1–T6)

- [ ] Ejecutar suite completa Vitest y comandos selectivos documentados.
- [ ] Confirmar que no quedan imports a la antigua config raíz y que los escenarios inicializan sus configs/fixtures de test sin depender de templates.
- [ ] Confirmar el inventario completo origen→destino y resolver todo test no migrado con justificación.
- [ ] Ejecutar `pnpm typecheck` y `pnpm build`.
- [ ] Confirmar que `test/` no se incorpora a runtime/artefactos publicados y que paquetes de producto no dependen de Vitest.
- [ ] Marcar el DoD y estados de spec/plan/tasks/README de forma consistente al cerrar cada fase.
