# Plan JSON Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-09-19
- **Estado:** ✅ implementado (Oleada A).
- **Prerrequisito:** infraestructura común (`specs/fields/common/*`). ✅

## Estado actual (implementado)

- `JsonField` en la unión; postgres `JSONB`, mongo objeto anidado.
- `castValue('json', v)`: `JSON.parse` cuando el valor llega como string; preserva objetos/arrays.
- Validación de round-trip serializable en server y cliente (inline en `defaultValidateType`).
- `JsonField.svelte`: textarea mono con validación JSON y prettify al blur.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | ✅ `JsonField` en la unión | R1 | Resuelto |
| G2 | ✅ Columna `JSONB` (postgres) / objeto (mongo) | R1.1 | Resuelto |
| G3 | ✅ Validación de serializable (server + cliente) | R3 | Resuelto |
| G4 | ✅ Editor JSON en el Admin (textarea validado + prettify) | R4 | Resuelto |

## Enfoque de implementación

- **G2**: añadir `JSONB` a `columnType` (postgres) y pasar el objeto tal cual en mongo; `castValue` reutiliza `JSON.parse` cuando el valor llega como string.
- **G3**: helper `json(value)` compartido que intenta el round-trip.
- **G4**: textarea con validación JSON (degrade) o editor simple.

## Orden sugerido

1. Tipos + columna `JSONB` (con common Fase 1 y adaptadores).
2. Casting + validación.
3. Editor JSON en el Admin.

## Riesgos

- `unique` sobre JSONB y el cast de strings: definir comportamiento exacto antes de tocar adaptadores.
- No confundir `json` (dato libre) con `richText` (documento editor estructurado).