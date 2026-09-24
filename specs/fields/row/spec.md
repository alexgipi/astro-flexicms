# Spec Row Field — FlexiCMS

- **Referencia:** `docs/fields/row.md` (Payload)
- **Ámbito:** campo `row`: agrupa campos en una fila horizontal en el Admin. Las opciones comunes viven en `../common/spec.md`; aquí solo las específicas del tipo.
- **Última actualización:** 2026-09-22
- **Prerrequisitos:** `specs/fields/common/spec.md` y la Fase UI de campos.

## Contexto

`row` es un campo **solo de presentación**: muestra sus `fields` en una fila (cada uno con su `width`). No guarda ningún valor ni cambia la estructura del documento.

## Requisitos

### R1 — Tipo

```ts
interface RowField extends FieldBase {
	type: 'row';
	fields: Field[]; // requerido
}
```

- **R1.1** `fields` requerido.
- **R1.2** No tiene `name` (ni valor ni APIs): es puramente layout.
- **R1.3** Cada campo de la fila usa `admin.width` (el total de la fila es 100%).

### R2 — Opciones específicas

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `fields` \* | row | — | Campos en la fila (requerido). |
| `admin` | row | — | Solo comunes (`condition`...) — width no aplica al propio row. |

### R3 — Validación default

1. No valida valores propios; los `fields` de la fila validan por sus reglas (paths normales del padre).

### R4 — Comportamiento common aplicado

- `condition` → muestra/oculta toda la fila.
- `hidden`/`access` → si el row lo tiene, se aplica a la fila completa.

## Ejemplos

```ts
{
	type: 'row',
	fields: [
		{ name: 'name', type: 'text', required: true, admin: { width: '50%' } },
		{ name: 'code', type: 'text', admin: { width: '25%' } },
		{ name: 'level', type: 'number', admin: { width: '25%' } },
	],
}
```

## Criterios de aceptación (Definition of Done)

- [x] `RowField` en la unión.
- [x] No se persiste nada; los campos conservan sus paths normales (harness `flattenContainerFields` + `buildPatch` verdes).
- [x] Render en fila en la vista de edición (SSR `astro build` pasa con el fixture `row` real).
- [x] `width` de cada campo respetado en SSR.
- [ ] Validación final con suma exacta de `width` = 100% (UI fina pendiente).

## Desviaciones del contrato

- Ninguna estructural: `row` es a efectos de datos transparente (parity con Payload).