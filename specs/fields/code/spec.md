# Spec Code Field — FlexiCMS

- **Referencia:** `docs/fields/code.md` (Payload)
- **Ámbito:** campo `code`: guarda un bloque de código como string, con highlight de sintaxis en el Admin. Las opciones comunes viven en `../common/spec.md`; aquí solo las específicas del tipo y sus ejemplos.
- **Última actualización:** 2026-09-18
- **Prerrequisitos:** `specs/fields/common/spec.md`.

## Contexto

`code` es un `textarea` con fuente monospace y `admin.language` para el resaltado de sintaxis. En la BD se almacena como string (`TEXT`/`string`). El resaltado es puramente editorial (server-side no valida sintaxis por defecto).

## Requisitos

### R1 — Tipo

```ts
interface CodeField extends FieldBase {
	name: string;
	type: 'code';
}
```

- **R1.1** Almacena un string en la BD; en la API se expone como `string`.

### R2 — Opciones específicas

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `admin.language` | code | — | Lenguaje para el resaltado de sintaxis (ej. `typescript`, `json`). |
| `admin.editorOptions` | code | — | Opciones del editor de código (tema, wrap, etc.). |

- `minLength`/`maxLength`: como decisión FlexiCMS se pueden heredar de `textarea` (documentar si se aplican).

### R3 — Validación default

1. `required` → el valor no puede ser vacío.
2. La sintaxis **no** se valida (solo si un `validate` custom lo exige).

### R4 — Comportamiento common aplicado

- `defaultValue`, `condition`, `hidden`, `access` → según common.
- `index`/`unique` → índices sobre el string.

## Ejemplos

### Básico

```ts
{
	name: 'snippet',
	type: 'code',
	admin: { language: 'typescript' },
}
```

## Criterios de aceptación (Definition of Done)

- [x] `CodeField` en la unión; casting/BD = `text` (`TEXT`/`string`).
- [x] Validación required (`minLength`/`maxLength` heredados de `textarea`).
- [x] Editor de código (textarea monospace) en la vista de edición; `admin.language` propagado en form-meta.
- [ ] Resaltado/etiqueta de sintaxis según `admin.language` en la UI (pendiente).

## Desviaciones del contrato

- El resaltado de sintaxis es opcional en FlexiCMS (depende de una librería, ej. Shiki): sin ella, el campo se renderiza como textarea monospace. **Verificado 2026-09-19** (textarea mono; `admin.language` propagado en form-meta; la etiqueta/resaltado en la UI queda pendiente).
- `admin.editorOptions` se documenta pero su contenido depende del editor elegido.
- Nota Oleada A: `language` vive en `admin.language` (parity spec), no top-level del campo.