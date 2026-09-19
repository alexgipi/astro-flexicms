# Plan RichText Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-18
- **Estado:** tipo no implementado; doc de referencia es un stub.
- **Prerrequisito:** infraestructura común + `blocks` (⭐ priorizado, ver `../blocks/plan.md`).

## Estado actual (implementado)

- No existe `richText` en la unión ni en adaptadores.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | No existe `RichTextField` en la unión | R1 | Tipado |
| G2 | Sin formato de documento JSON definido | R1.1 | Datos |
| G3 | Sin editor en el Admin | R4 | UX |
| G4 | Sin integración con bloques | R1.2/R4 | Feature core |

## Enfoque de implementación

- **Prioridad:** `blocks` es el campo ⭐ priorizado del usuario; `richText` se apoya en él para la integración "bloques dentro del contenido".
- **G2**: definir el esquema mínimo de nodos (párrafo, heading, bold/italic/code, link, list, bloque embebido reutilizando `Block`) y su validación/casting.
- **G3**: editor Svelte mínimo (contenteditable + toolbar) con render del documento; degradable a un textarea JSON mientras tanto.
- **G4**: el nodo "block" del editor embebe un bloque con el mismo shape y reglas de `blocks`.

## Orden sugerido

1. Modelo de documento JSON (G2) + tipos.
2. Persistencia (JSONB) + validación.
3. Editor mínimo + render (G3).
4. Integración con blocks (G4) — tras `../blocks/`.

## Riesgos

- El editor propio es ambicioso: mantener el formato mínimo y no acoplarlo al editor (el documento es agnóstico del editor).
- Los bloques dentro del rich text duplican render si no se reutiliza el componente de `blocks`.