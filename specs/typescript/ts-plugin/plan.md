# Plan TypeScript Plugin — FlexiCMS

Análisis de la decisión futura frente al contrato (`spec.md`) y enfoque candidato.

- **Última actualización:** 2026-12-12
- **Estado:** 📐 Propuesta — no implementada. Decisión vigente (2026-12-12): diferir; en Payload es experimental y aquí exigiría introducir el tipo branded `FlexiComponent` (cambio de contrato). Esta spec fija el diseño por si se reabre.

## Estado actual (por qué se difirió)

- Los custom components son **strings `"path#Export"`** (`packages/core/src/flexi/types.ts` L150–155 y `AdminRootComponents` L1023+) tipados como `string | string[]` planos. El plugin de Payload detecta posiciones por el tipo contextual `PayloadComponent`; sin un tipo equivalente, el plugin daría falsos positivos en cualquier string del config (labels, slugs, names).
- La normalización ya existe (`packages/core/src/import-map/normalize.ts`: `NormalizedComponentRef`, `"#default"` para default export) — la semántica del plugin es replicable, pero el **prerrequisito** es el cambio tipado, no el plugin en sí.
- El ecosistema de custom components tiene specs abiertas (`custom-providers` 📐, `views` diferido en `root-components`): el valor del plugin crece cuando esas superficies se estabilicen.
- Es **ortogonal a `../generating-types/`**: puede implementarse antes o después sin rehacer nada de ninguna de las dos.

## Brechas frente al contrato (si se decidiera implementar)

| # | Brecha | Requisito | Prioridad |
|---|--------|-----------|-----------|
| G1 | No existe el tipo `FlexiComponent`; componentes tipados como `string` | R1/R2 | Alta (prerrequisito) |
| G2 | Sin package del plugin | R3–R7 | Alta (si se implementa) |
| G3 | Detección `baseDir` (walk hasta `flexicms.config.ts`) | R9 | Media |
| G4 | Validación Svelte-aware (default export, `#default`) | R4/R5 | Media |

## Enfoque candidato (si se reabre la decisión)

1. **Fase 1 — Contrato branded:** introducir `FlexiComponent` en `types.ts` manteniendo compatibilidad con `normalizeRef`/import map (`discover.test.ts` en verde, sin cambios de runtime).
2. **Fase 2 — Detección:** plugin base que reconoce strings con tipo contextual `FlexiComponent` (y el shape estructural de R2).
3. **Fase 3 — Validación/autocomplete/go-to-definition:** R3–R7 Svelte-aware.
4. **Fase 4 — Config:** `baseDir` auto + override (R9); docs de instalación VS Code/Cursor (R10).
5. **Fase 5 — Cierre:** user docs, cross-refs, `specs/README.md`.

## Decisiones y riesgos

- **Coste real = G1** (cambio de contrato tipado), no el plugin en sí. El plugin es una pieza aislada (package nuevo, solo IDE).
- **Riesgo del cambio branded:** es compatible en runtime pero visible para todo consumidor tipado de `admin.components`/`AdminRootComponents`; exige una pasada de typecheck global y posible `as FlexiComponent` en configs existentes si el branded es nominal estricto (alternativa: branded "light" aceptando `string` literal sin error).
- **Riesgo de valor insuficiente:** sin aliases (R8) y con componentes Svelte mayormente default-export, el plugin valida menos de lo que valida en Payload (donde los named exports en TS/React son la norma). Re-evaluar el valor real cuando `custom-components/` esté estable.

## Cuándo reabrir

- `../../custom-components/` estabilizado (`custom-providers` y `views` cerrados) y con uso real de componentes custom en templates/proyectos.
- Demanda de usuarios (falsos typos en paths que el import map solo detecta en runtime).
- Aparición de aliases de tsconfig en templates (reabriría también R8).

Si ninguno aparece, mantener diferido indefinidamente es una decisión válida y ya documentada.
