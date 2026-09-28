# Spec RichText Field — FlexiCMS

- **Referencia:** `docs/fields/rich-text.md` (Payload — doc parcial, editor pendiente)
- **Ámbito:** campo `richText`: contenido estructurado producido por un editor WYSIWYG; puede integrar `blocks` como contenido embebido.
- **Última actualización:** 2026-09-27
- **Estado:** tipo declarado en la unión; el resto del contrato (formato de documento, persistencia, validación, editor e integración con `blocks`) está sin implementar.
- **Prerrequisitos:** `specs/fields/common/spec.md` y `specs/fields/blocks/spec.md` (integración de bloques dentro del editor).

## Contexto

El doc de referencia es un stub: la funcionalidad exacta (editor, formato de datos) queda pendiente. FlexiCMS define su propio alcance mínimo: un árbol JSON serializable de nodos (inspirado en Lexical), con las marcas de texto básicas y soporte para bloques embebidos (misma forma que `blocks`). No exige ningún editor específico ni React.

## Requisitos

### R1 — Tipo

```ts
interface RichTextField extends FieldBase {
	name: string;
	type: 'richText';
}
```

- **R1.1** Almacena un documento JSON (`object`); en la API se expone como tal.
- **R1.2** Con `editor.features`, puede habilitar `BlocksFeature` que embebe bloques en el documento (ver `../blocks/`).

### R2 — Opciones específicas

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `admin.placeholder` | richText | — | Placeholder del editor. |
| `editor` | richText | — | Config del editor (features, bloques habilitados). Pendiente de decisión de editor. |

### R3 — Validación default

1. `required` → el documento no puede estar vacío (sin nodos o sin contenido).
2. El valor debe ser un JSON serializable en forma de documento (estructura de nodos FlexiCMS).

### R4 — Comportamiento common aplicado

- `defaultValue`, `condition`, `hidden`, `access` → según common.
- Los bloques embebidos siguen la persistencia y reglas de `blocks` (JSONB).

## Ejemplos

### Básico

```ts
{ name: 'content', type: 'richText' }
```

### Con bloques habilitados

```ts
{
	name: 'body',
	type: 'richText',
	editor: { features: ['paragraph', 'heading', 'bold', 'italic', 'link', 'blocks'] },
}
```

## Criterios de aceptación (Definition of Done)

- [x] `RichTextField` en la unión (`src/lib/flexi/types.ts`).
- [ ] Formato de documento JSON mínimo definido (nodos y marcas), con validación.
- [ ] Editor en el Admin degradable (textarea con toolbar mínimo) — sin depender de React.
- [ ] Integración con `blocks` (embebido y render) — `blocks` ya está implementado, así que esta es la única dependencia cerrada que queda por aprovechar.

## Desviaciones del contrato

- Payload usa Lexical (React). FlexiCMS define su propio formato de documento JSON con editor propio (posible editor contenido en Svelte), priorizando la integración con `blocks`.
- La doc de Payload para rich-text es un stub: este spec fija el alcance mínimo de FlexiCMS.