# Tasks RichText Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-27
- **Estado:** prerrequisitos cumplidos (`common` y `blocks` implementados). Solo G1 (tipo en la unión) está cerrada; quedan G2–G4. Es el **único tipo de campo sin implementar**.

## Fase 1 — Modelo de documento (R1.1/R1.2)

- [ ] Esquema JSON mínimo: nodos (paragraph, heading, list), marcas (bold/italic/code/link)
- [ ] Nodo `block` embebido reutilizando el shape de `blocks`
- [x] `RichTextField` en la unión (`src/lib/flexi/types.ts`); falta la validación del documento en server/cliente

## Fase 2 — Persistencia

- [ ] Columna `JSONB` (postgres) / objeto (mongo)
- [ ] Casting/serialización del documento

## Fase 3 — Editor mínimo (R4)

- [ ] `RichTextField.svelte`: toolbar (negrita, cursiva, enlaces, listas) + contenteditable, degradable a textarea JSON
- [ ] Render del documento (para vistas previas/página pública)

## Fase 4 — Integración con blocks (requiere `../blocks/`)

- [ ] Insertar bloques desde el editor + edit/remove (reutiliza `BlocksField` admin)
- [ ] Render de bloques embebidos idéntico a los bloques sueltos

## Fase 5 — Verificación

- [ ] `GET /api/posts` devuelve `content` como documento JSON
- [ ] Guardar documento inválido devuelve error
- [ ] Bloque embebido persiste con su `blockType` y se renderiza