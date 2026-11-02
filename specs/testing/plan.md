# Plan — Suite de tests del monorepo FlexiCMS

Análisis de brechas y enfoque para cumplir `spec.md`.

- **Última actualización:** 2026-11-02
- **Estado:** Fases 1–6 completadas y verificadas.

## Estado actual

- `pnpm-workspace.yaml` incluye `packages/*` y `templates/*`, pero no `test/`.
- La raíz es el monorepo de desarrollo; `templates/` contiene proyectos consumidores, pero los tests de `scripts/tests/` heredaron imports de `flexicms.config.ts` de la antigua app ubicada en la raíz. Esa app ya no existe.
- `package.json` raíz declara Vitest, pero `pnpm test` compone principalmente scripts de paquetes y archivos `.ts` de `scripts/tests/` ejecutados con `tsx`.
- `packages/core/tests/` contiene lógica unitaria y pruebas de integración/operación; sus scripts de paquete invocan `tsx` y la suite no es Vitest uniforme.
- `packages/astro/tests/` mezcla SSR, compilación de componentes y checks ejecutados con `tsx`.
- `scripts/tests/` contiene checks de varias áreas; algunos conservan imports de `flexicms.config.ts` mediante rutas relativas heredadas de la estructura anterior, y muchos cuentan `passed`/`failed` manualmente. Cada caso debe tener una config de test propia o compartir una config/fixture solo si los requisitos son equivalentes; no se debe sustituir el import antiguo por un template.
- `test/fields/` es una primera prueba Vitest con config ficticia, pero aún no hay paquete workspace ni configuración central de test para el directorio.
- No hay un inventario único que relacione todos los comandos root/package con los archivos de test que ejecutan.

## Referencia Payload y decisión

En Payload 3.x, `test/` es un workspace de suite de test privado con helpers y suites de integración; `packages/payload` no tiene tests ni script `test`. El repositorio Payload también mantiene tests de paquete en otros casos, por lo que no se infiere una regla universal de mover cada test del monorepo.

Para FlexiCMS se elige explícitamente centralizar todos los tests de `packages/core/tests/` bajo `test/core/`, tanto unitarios como de integración. Esto busca una única suite Vitest y evita que `core` mantenga su propio runner/suite. Las pruebas unitarias seguirán siendo unitarias: probarán los módulos internos directamente y no cargarán una config falsa completa si no la requieren. Los tests de `astro` y los scripts de test restantes se migrarán por clasificación, no por traslado ciego.

## Brechas

| # | Brecha | Requisitos | Impacto |
|---|---|---|---|
| G1 | `test/` no es paquete workspace ni tiene suite/config central | T1–T2 | No hay comando Vitest común ni dependencias propias de suite |
| G2 | Runners/assertions mixtos, gran parte basada en `tsx` y checks ad hoc | T2, T4 | Reporte, filtros, lifecycle y exit codes inconsistentes |
| G3 | Scripts legacy importan `flexicms.config.ts` de la antigua app raíz, ya inexistente, y carecen de configs controladas por caso | T3, T5 | Acoplamiento accidental a fixtures/datos de desarrollo |
| G4 | `core` y `astro` tienen tests dentro de paquetes | T4 | Dificulta el objetivo de una suite central y mantiene scripts duplicados |
| G5 | Falta clasificación/inventario de scripts legacy | T4, T6 | Riesgo de perder cobertura o borrar herramientas no-test |
| G6 | Configs especializadas y recursos compartidos no tienen patrón común | T2–T3 | Posibles conflictos de entorno/paralelismo y cleanup frágil |

## Enfoque por fases

1. **Base del proyecto:** añadir `test` al workspace, crear package privado, configuración Vitest central y comandos de selección. Migrar/adaptar `test/fields` como primera suite de referencia.
2. **Inventario y helpers:** catalogar scripts actuales por área, tipo, config/DB/servidor/entorno y comando; construir solo helpers comunes justificados.
3. **Migración de core:** mover todos los tests de `packages/core/tests/` a `test/core/`, convertirlos a Vitest, separar unit/integration y usar configs/fixtures específicos o helpers compartidos cuando los escenarios sean equivalentes. Mantener evidencia funcional equivalente.
4. **Migración de Astro y scripts:** mover tests de `packages/astro/tests/` y `scripts/tests/` a las áreas apropiadas; integrar SSR/componentes en perfiles Vitest y clasificar herramientas no-test para excluirlas.
5. **Retirada y cierre:** eliminar runners/archivos/comandos antiguos solo después de ejecutar reemplazos; actualizar documentación, scripts e inventario; ejecutar suite central, typecheck y build. La retirada legacy está completada; falta observar la verificación final de Fase 6.

Las fases 3 y 4 pueden dividirse por área funcional en ejecución, pero cada grupo de tests debe conservar trazabilidad de origen, nuevo destino y comando de verificación. No se requiere que toda la migración ocurra en un único cambio.

## Riesgos y mitigaciones

- **Regresión/pérdida de checks al convertir aserciones manuales:** conservar matriz origen→destino y revisar semántica de cada assertion; no mezclar cambios de producto.
- **Fixtures enormes que simulan la app completa:** crear configuraciones mínimas por necesidad y reutilizar solo infraestructura estable.
- **Test globals/estado cruzado:** crear datos por test o resetear fixture; serializar solo tests que compartan DB/servidor.
- **Tiempo de migración:** migrar por área con comandos Vitest en paralelo al legado temporalmente; retirar el legado por lote al verificar equivalencia, sin mantener doble suite permanentemente.
- **Imports internos desde `test/`:** definir aliases/paths permitidos y evitar que el paquete test se publique o se convierta en dependencia de runtime.
- **Entornos SSR/Svelte incompatibles con node unit:** configurar proyectos Vitest separados y establecer setup específico por entorno.

## Verificación final

- Comprobar `pnpm --filter <test-package> test` (o comando definido) y comandos selectivos por suite.
- Confirmar que la lista de archivos descubiertos corresponde a tests, no fixtures/helpers.
- Ejecutar suites unitarias, integración, HTTP/SSR según disponibilidad de servicios y variables de entorno; dejar explícitos los casos condicionales live.
- Buscar imports residuales de `flexicms.config` raíz dentro de tests y justificar cada excepción.
- Confirmar ausencia de runner artesanal en tests migrados y ausencia de comandos `tsx` para ejecutar tests migrados.
- Ejecutar `pnpm typecheck` y `pnpm build`.
