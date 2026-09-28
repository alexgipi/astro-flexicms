# Plan RichText Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-27
- **Estado:** tipo declarado y validado, pero **sin implementar**: faltan el formato de documento, el editor y la integración con `blocks`. El doc de referencia es un stub.
- **Prerrequisito:** infraestructura común ✅ + `blocks` ✅ (⭐ priorizado, ver `../blocks/plan.md`) — pendientes solo los pasos 1–4 de abajo.

## Estado actual (implementado)

- `RichTextFieldType` está declarado en la unión `Field` (`src/lib/flexi/types.ts`) y validado en config.
- **No** existe persistencia, validación del documento ni render en el Admin: un campo `richText` no es utilizable todavía.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| ~~G1~~ | ~~No existe `RichTextField` en la unión~~ | R1 | **Cerrada** (2026-09-27) |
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
4. Integración con blocks (G4) — desbloqueada: `blocks` ya está implementado, así que este es el siguiente trabajo de esta spec.

## Riesgos

- El editor propio es ambicioso: mantener el formato mínimo y no acoplarlo al editor (el documento es agnóstico del editor).
- Los bloques dentro del rich text duplican render si no se reutiliza el componente de `blocks`.