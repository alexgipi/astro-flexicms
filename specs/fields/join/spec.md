# Spec Join Field — FlexiCMS

- **Referencia:** `docs/fields/join.md` (Payload)
- **Ámbito:** campo `join`: relación **inversa** (virtual). En lugar de guardar IDs, consulta la colección que apunta hacia este documento y devuelve los matches. No se persiste.
- **Última actualización:** 2026-09-18
- **Prerrequisitos:** `specs/fields/common/spec.md`, `specs/fields/relationship/spec.md` (lado directo) y capa de queries + auth (**bloqueante**: FlexiCMS aún no tiene Local API).

## Contexto

`join` es el "populate inverso": si `Post.author` es un `relationship` a `users`, un `JoinField` en `users` (`collection: 'posts', on: 'author'`) devuelve los posts de ese usuario. Al ser virtual, no se guarda en BD: su valor se resuelve en la capa de read/query del documento. Payload lo implementa sobre su Local API (que FlexiCMS aún no tiene), por lo que esta spec queda **bloqueada** hasta que exista esa arquitectura.

## Requisitos

### R1 — Tipo

```ts
interface JoinField extends FieldBase {
	type: 'join';
	collection: string;   // colección que apunta a este documento
	on: string;           // path del relationship inverso dentro de `collection`
	where?: Where;        // filtro estático opcional
	defaultLimit?: number; // límite por defecto de resultados
	maxDepth?: number;    // profundidad de populate de cada match
}
```

- **R1.1** Valor: array de `{ relationTo?, value, ...doc }` (docs matching, con populate por `maxDepth`). Se expone solo si `read` lo autoriza.
- **R1.2** No requiere `name` persistente (se ignora en BD).

### R2 — Opciones específicas

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `collection` \* | join | — | Colección cuyo campo `on` apunta aquí. |
| `on` \* | join | — | `name` del `relationship` en `collection` que referencia esta colección. |
| `where` | join | — | Filtro `Where` adicional. |
| `defaultLimit` | join | — | Límite de docs devueltos. |
| `maxDepth` | join | — | Profundidad de populate de cada resultado. |

### R3 — Validación default

1. `validateConfig`: `collection` existe; `on` es un campo `relationship` de `collection` cuyo `relationTo` incluye la colección actual.
2. `where` debe ser un `Where` válido (mismo parser de queries).
3. `defaultLimit`/`maxDepth` >= 0.

### R4 — Comportamiento common aplicado

- **No se persiste** (virtual): nada en BD ni casting.
- En la API se resuelve vía query a `collection` (filtro `on` = id del doc + `where`), con paginación (`defaultLimit`) y populate.
- `hidden` → se excluye de las respuestas.
- Acceso: hereda `read` del doc + revalida `read` en `collection`.

## Ejemplos

```ts
// En la colección `users`:
{
	name: 'posts',
	type: 'join',
	collection: 'posts',
	on: 'author',
	defaultLimit: 50,
	maxDepth: 0,
}
```

## Criterios de aceptación (Definition of Done)

- [ ] `JoinField` tipado y validado en `validateConfig`.
- [ ] No se persiste en BD (cero cambios en casting/adaptadores).
- [ ] Endpoint/read resuelve los matches con `where`, `defaultLimit` y `maxDepth`.
- [ ] Excluido de la API si `hidden` o sin permiso `read` sobre `collection`.

## Desviaciones del contrato

- **Bloqueado hasta la arquitectura de Local API** (AGENTS.md/`docs/`): el `join` de Payload se resuelve en Local API; FlexiCMS lo resolverá internamente en la capa de read (misma queries que REST) cuando exista.
- `hasMany` en `join` no existe como opción (siempre devuelve array), igual que Payload.