# Spec — Suite de tests del monorepo FlexiCMS

- **Ámbito:** organizar y ejecutar los tests de desarrollo del CMS desde un proyecto `test/` del workspace, migrarlos a Vitest y sustituir las dependencias legacy de la antigua app raíz por configuraciones y fixtures de test controlados.
- **Referencia:** estructura de integración de Payload 3.x (`test/` como proyecto workspace y `packages/payload` sin suite propia). Es una referencia de arquitectura, no un requisito de copiar todas sus decisiones.
- **Última actualización:** 2026-11-03
- **Estado:** Fases 1–4 implementadas y verdes; Fases 5–6 (retirada del legado y cierre) pendientes. Evidencia: `pnpm --filter flexicms-test-suite test` = 48 archivos / 257 tests passed, 7 archivos / 41 tests skipped por condición live; `pnpm typecheck` y `pnpm build` verdes.
- **Decisión de alcance:** todos los tests que hoy están en `packages/core/tests/` se migran a `test/`, incluidos los unitarios. Se organizan allí por paquete y tipo. No implica que todo test deba inicializar FlexiCMS ni usar una configuración de aplicación.

## Contexto y límites

El repositorio es el monorepo de desarrollo de FlexiCMS, compuesto por packages y proyectos en `templates/`; la raíz ya no contiene la antigua app consumidora. Varios tests legacy de `scripts/tests/` conservan imports relativos a `flexicms.config.ts`, que existía cuando la app estaba en la raíz y ya no existe. La suite nueva debe proporcionar configuración propia para cada escenario de test: una configuración específica por caso cuando los requisitos difieran, o fixtures/configs compartidos cuando representen de verdad la misma base de comportamiento. `templates/` no sustituye esas configuraciones de test. Conviven además scripts ejecutados con `tsx`, checks con contadores propios y una prueba Vitest inicial en `test/fields/`.

La suite importa los paquetes workspace o módulos internos de `src` cuando corresponda, y prepara configuraciones/fixtures bajo `test/`. Un template solo se involucra si existe un objetivo separado y explícito de probar ese template; no se usa para suplir las configs desaparecidas de la app raíz.

Esta spec cubre tests automatizados de desarrollo. No cubre QA manual/visual, migraciones de datos de producto ni tests que deban formar parte de los artefactos publicados de cada paquete.

## Principios

1. **Un solo proyecto de tests:** `test/` será un paquete privado incluido en `pnpm-workspace.yaml` y el lugar canónico de tests del monorepo.
2. **Vitest como runner y aserciones:** los tests automatizados usarán `describe`/`it`/`expect` y lifecycle hooks de Vitest; no crearán runners artesanales con `passed`/`failed`, `process.exit` o funciones `test` propias.
3. **Ubicación central, alcance explícito:** se centralizan archivos y ejecución, pero se distingue entre unit, integración, HTTP/SSR y otros entornos. Los tests unitarios pueden importar directamente módulos internos y no necesitan inicializar una app.
4. **Configuración reproducible:** cada escenario dispone de una config de test propia o reutiliza una config compartida cuando sus requisitos sean equivalentes. Los fixtures viven en `test/`; los templates no son fuente implícita de configuración.
5. **Configuración de Vitest centralizada:** la raíz de `test/` mantiene la configuración común y proyectos/perfiles para diferencias reales de entorno. No se crea un archivo de configuración por test.
6. **Aislamiento de recursos:** bases de datos, servidores, archivos temporales y procesos iniciados por tests se crean/limpian mediante helpers y lifecycle hooks; tests que comparten recursos serializan la ejecución cuando corresponda.

## Organización objetivo

La estructura exacta puede ajustarse durante la implementación, conservando estas responsabilidades:

```text
test/
  package.json
  vitest.config.ts                 # o configuración central referenciada desde la raíz
  __helpers/                       # fixtures y utilidades compartidas
  core/
    unit/                          # unidades puras y pruebas internas de @flexicms/core
    integration/                   # Local API, hooks, adapters, versiones, etc.
  astro/
    unit/
    integration/                   # SSR, endpoints y flujos que integran core + Astro
  fields/
    config.ts                      # fixture mínimo por área
    *.spec.ts
```

La suite puede usar proyectos Vitest nombrados (por ejemplo `unit`, `integration`, `ssr`) para aislar inclusiones, entorno, setup, paralelismo y timeouts. Los nombres y el número de proyectos se decidirán según necesidades verificadas; no se duplicarán configs sin motivo.

## Requisitos

### T1 — Proyecto de tests en pnpm workspace

- **T1.1** `pnpm-workspace.yaml` incluye `test` como workspace package, conservando los globs actuales de `packages/*` y `templates/*`.
- **T1.2** `test/package.json` identifica un paquete privado dedicado a la suite del CMS; sus dependencias de test se declaran explícitamente y usa `pnpm`.
- **T1.3** El paquete declara dependencias `workspace:*` de los paquetes que consume en tests cuando corresponda, sin depender accidentalmente de una aplicación fuera de `test/`.
- **T1.4** Los comandos de raíz delegan en el proyecto `test/` para ejecución general y selectiva. Se documentan comandos para toda la suite y para categorías/áreas.
- **T1.5** Los scripts de producción/build de `packages/core` no dependen del paquete `test/`; el paquete de tests no se publica ni forma parte del runtime del CMS.

### T2 — Vitest centralizado

- **T2.1** Todos los tests automatizados migrados se ejecutan bajo Vitest y usan sus APIs estándar de test y aserción.
- **T2.2** Existe una configuración central que define explícitamente archivos incluidos/excluidos y proyectos/entornos necesarios. Los tests no se descubren accidentalmente por broad globs que incluyan fixtures, helpers o scripts.
- **T2.3** Los comandos de test retornan exit code correcto ante fallos y exponen errores/assertions individualizados desde Vitest; no dependen de contadores o salidas de consola como mecanismo de fallo.
- **T2.4** Los comandos permiten ejecutar toda la suite, una categoría y un archivo/área sin tener que mantener una cadena manual de `tsx archivo.ts` por test.
- **T2.5** La configuración define política explícita para concurrencia, timeout y setup; suites con DB/servidor compartido pueden declararse seriales sin serializar innecesariamente las pruebas unitarias.
- **T2.6** Las configuraciones especializadas (por ejemplo, compilación SSR/Svelte o entorno DOM) se integran mediante proyectos/configuración central o presets compartidos, no mediante runners ad hoc.

### T3 — Configuraciones y fixtures ficticios

- **T3.1** Las pruebas que requieren config FlexiCMS importan una configuración de fixture pequeña, local al área o compartida por helper; no importan configs de `templates/` salvo una prueba explícita del proyecto consumidor.
- **T3.2** Los fixtures declaran solo colecciones, globals, campos, hooks y opciones requeridos por el caso. Deben ser legibles y deterministas.
- **T3.3** Cada fixture tipa su config con los tipos de FlexiCMS y valida la config cuando esa validación forma parte del objetivo del test; no se usa `as` para ocultar errores de fixture salvo una frontera deliberada y documentada (por ejemplo, adapter de test mínimo).
- **T3.4** La suite provee helpers reutilizables para construir/inicializar instancias, DB en memoria, requests, archivos temporales y cleanup cuando varias áreas compartan la misma necesidad.
- **T3.5** Los tests unitarios de funciones/módulos puros no cargan configs o instancias completas sin necesidad.
- **T3.6** Los fixtures de integración no reutilizan datos mutables globales entre tests; setup/cleanup garantiza independencia o establece explícitamente una suite serial con reset reproducible.

### T4 — Migración de tests existentes

- **T4.1** Todos los tests de `packages/core/tests/` se trasladan a `test/core/`, manteniendo correspondencia trazable entre archivo origen y destino hasta completar la migración.
- **T4.2** Los tests de `packages/astro/tests/` se trasladan a `test/astro/` como parte del mismo modelo central, con configuraciones necesarias para SSR/Svelte donde aplique.
- **T4.3** Los tests automatizados de `scripts/tests/` se clasifican por área y se trasladan a `test/`; `scripts/` queda reservado para herramientas/scripts de desarrollo que no sean suites automatizadas.
- **T4.4** Cada test migrado conserva el propósito y las aserciones funcionales previas; cambios de comportamiento de producto no se mezclan con una conversión mecánica de runner.
- **T4.5** Los helpers que son infraestructura de test, por ejemplo conformidad reutilizable de adapters, se ubican bajo `test/__helpers/` o el área común adecuada y se importan desde los tests Vitest.
- **T4.6** No quedan tests ejecutables solo por invocación manual de un `.ts` que reporte éxito mediante `console.log`; los scripts de herramientas que no son tests se identifican claramente y quedan fuera de los comandos de suite.
- **T4.7** Una vez migrados y verificados los tests de cada origen, se eliminan los archivos de tests antiguos de `packages/*/tests/` y `scripts/tests/`, además de scripts package/root obsoletos. No se borran helpers de producción ni herramientas no-test.
- **T4.8** Los nombres de test siguen una convención Vitest (`*.test.ts` o `*.spec.ts`) coherente y los comandos no dependen de nombres antiguos `*-check.ts` para descubrir tests.

### T5 — Configuración propia de los escenarios de test

- **T5.1** Ningún test importa una configuración inexistente de la antigua app raíz ni usa un template como sustituto de fixtures de test.
- **T5.2** Los tests HTTP/SSR de integración inicializan FlexiCMS con una configuración/fixture ubicada en `test/`, específica del caso o compartida por un helper adecuado.
- **T5.3** Las configuraciones compartidas se reutilizan solo cuando sus colecciones, hooks y opciones son compatibles con los escenarios que las consumen; las diferencias relevantes permanecen en configs específicas por test/área.
- **T5.4** La suite puede ejecutarse desde la raíz del monorepo de forma determinista sin depender de la antigua app raíz ni del estado mutable de un template.

### T6 — Cobertura, documentación y compatibilidad de comandos

- **T6.1** Se mantiene una matriz/inventario de migración para que ningún test existente se pierda silenciosamente.
- **T6.2** Los comandos públicos de desarrollo (`pnpm test`, comandos por área y suites HTTP/SSR si aplican) quedan actualizados y documentados en scripts/package del root y `test/`.
- **T6.3** Se actualizan referencias internas que describen paths o comandos anteriores cuando la migración de un área se completa.
- **T6.4** `pnpm typecheck` y `pnpm build` continúan funcionando; el proyecto de test no introduce dependencias de test en los paquetes de runtime.
- **T6.5** CI (si está configurada para estos comandos) ejecuta la suite central o sus jobs equivalentes y falla ante cualquier test Vitest fallido.

## Criterios de aceptación / Definition of Done

- [x] `test/` es un workspace package privado y tiene una configuración central de Vitest con perfiles/proyectos explícitos.
- [x] Existe un comando central Vitest para la suite y comandos selectivos útiles por paquete/área/categoría.
- [ ] Todos los tests que estaban en `packages/core/tests/` han sido migrados a `test/core/` y se ejecutan en Vitest.
- [ ] Los tests de `packages/astro/tests/` y `scripts/tests/` han sido clasificados y migrados o tienen una decisión documentada si son herramientas no-test/fuera de alcance.
- [x] Los tests que requieren FlexiCMS usan configs/fixtures propios de `test/`; los compartidos se justifican por equivalencia entre escenarios y no por conveniencia (`test/fields/fixtures/app-config.ts`, `test/local-api/fixtures/app-config.ts`, `test/versions/fixtures/versions-config.ts`, `test/fields/fixtures/geo-live-config.ts`).
- [x] Los tests unitarios pueden probar módulos internos sin inicializar innecesariamente una aplicación CMS (proyecto `unit`).
- [x] No quedan contadores/runners artesanales en tests migrados; Vitest controla discovery, assertions y exit codes (sin `passed`/`failed`, `process.exit` ni `it()` vacíos en `test/`).
- [ ] Los tests antiguos y scripts obsoletos se retiran después de verificar sus reemplazos, sin borrar herramientas que no sean tests.
- [x] `pnpm test` (y los comandos documentados de selección) ejecutan los tests esperados; `pnpm typecheck` y `pnpm build` pasan.
- [x] Inventario de migración y documentación de ejecución están actualizados (`specs/testing/inventory.md`).

## Fuera de alcance

- QA visual/manual con navegador y aceptación de diseño.
- Añadir cobertura funcional nueva no necesaria para preservar la existente durante la migración.
- Cambiar APIs públicas o comportamiento del CMS para facilitar tests, excepto ajustes pequeños de testability aprobados como tarea separada.
- Convertir pruebas manuales de consumo de templates en tests de paquete; pueden requerir una suite e2e de templates separada.
- Exigir que todos los tests usen DB real: la elección de memoria vs DB real depende del contrato probado y se especifica por suite/área.
