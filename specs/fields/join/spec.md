# Spec Join Field — FlexiCMS

- **Referencia:** `docs/fields/join.md` (Payload)
- **Ámbito:** campo `join`: relación **inversa** (virtual). En lugar de guardar IDs, consulta la colección que apunta hacia este documento y devuelve los matches. No se persiste.
- **Última actualización:** 2026-09-21
- **Prerrequisitos:** `specs/fields/common/spec.md`, `specs/fields/relationship/spec.md` (lado directo), capa de queries + auth, Local API y queries/pagination (parity R5).

## Contexto

`join` es el "populate inverso": si `Post.author` es un `relationship` a `users`, un `JoinField` en `users` (`collection: 'posts', on: 'author'`) devuelve los posts de ese usuario. Al ser virtual, no se guarda en BD: su valor se resuelve en la capa de read/query del documento. Payload lo implementa sobre su Local API (que FlexiCMS aún no tiene), por lo que esta spec queda **bloqueada** hasta que exista esa arquitectura.

## Requisitos

### R1 — Tipo

```ts
interface JoinField extends FieldBase {
	type: 'join';
	collection: string;    // colección que apunta a este documento
	on: string;            // path del relationship inverso dentro de `collection`
	where?: Where;         // filtro estático opcional
	defaultLimit?: number; // límite por defecto de resultados
	defaultSort?: string;  // sort por defecto (`'createdAt'`, `'-title'`, lista por comas)
	maxDepth?: number;     // profundidad de populate de cada match
	admin?: {
		defaultColumns?: string[]; // columnas de la tabla (campos de `collection`)
		allowCreate?: boolean;     // control "Nuevo {target}" (default true)
		disableRowTypes?: boolean; // ocultar la columna Type (default false)
	};
}
```

- **R1.1** Valor (R5): `{ docs, hasNextPage }` (+ `totalDocs` si `count: true`), con populate por `maxDepth`. En el Admin se pinta como tabla read-only. Se expone solo si `read` lo autoriza.
- **R1.2** No requiere `name` persistente (se ignora en BD).

### R2 — Opciones específicas

| Opción | Aplica a | Default | Descripción |
| --- | --- | --- | --- |
| `collection` \* | join | — | Colección cuyo campo `on` apunta aquí. |
| `on` \* | join | — | `name` del `relationship` en `collection` que referencia esta colección. |
| `where` | join | — | Filtro `Where` adicional. |
| `defaultLimit` | join | 10 | Límite de docs devueltos. |
| `defaultSort` | join | — | Orden de los docs (string `campo`/`-campo`, lista por comas). |
| `maxDepth` | join | 0 | Profundidad de populate de cada resultado. |
| `admin.defaultColumns` | join | target `admin.defaultColumns` → fallback | Columnas de la tabla Admin. |
| `admin.allowCreate` | join | `true` | Link "Nuevo {target}" (crea en la colección objetivo). |
| `admin.disableRowTypes` | join | `false` | Ocultar la columna Type. |

### R3 — Validación default

1. `validateConfig`: `collection` existe; `on` es un campo `relationship`/`upload` de `collection` cuyo `relationTo` incluye la colección actual.
2. `where` debe ser un `Where` válido (mismo parser de queries).
3. `defaultLimit`/`maxDepth` >= 0; `defaultSort` y `admin.defaultColumns` deben referenciar columnas conocidas (id, createdAt/updatedAt o campos, excl. join/ui) de la colección objetivo.

### R4 — Comportamiento common aplicado

- **No se persiste** (virtual): nada en BD ni casting.
- En la API se resuelve vía query a `collection` (filtro `on` = id del doc + `where`), con paginación (`defaultLimit`) y populate.
- `hidden` → se excluye de las respuestas.
- Acceso: hereda `read` del doc + revalida `read` en `collection`.

### R5 — Parity Payload: shape y query options `joins`

- Cada join devuelve `{ docs, hasNextPage }`. `totalDocs` solo si `count: true`.
- `hasNextPage` se calcula con probe `limit + 1` (slice a `limit`); `limit: 0` = todos.
- Query options por join (Local API y REST `?joins[fieldName][prop]`): `limit`, `where` (se mergea con el `where` estático del campo), `sort` (reemplaza `defaultSort`), `count`.
- `joins: false` (Local API) / `?joins=false` (REST) desactiva la resolución de todos los joins.
- `sort` es string (`campo`/`-campo`, lista por comas) → `SortKey[]` (helper `parseSortParam` en `src/lib/parse-sort.ts`, mismo parser que `?sort=` de listados).

### R6 — Admin (tabla read-only)

- Se resuelven los joins server-side en la página de edición (`[collection]/[id].astro`, `resolveJoins` con el user del admin), revalidando `read` del target; 403 → tabla vacía.
- Tabla con primera columna **Type** (label de la colección objetivo, `joinTypeLabel`), salvo `admin.disableRowTypes`, y columnas efectivas: `join.admin.defaultColumns` → `target.admin.defaultColumns` → fallback del listado (auth: id/email/username+2; resto: id+3), excluyendo join/ui/hidden.
- Link por fila al doc objetivo; `hasNextPage`/`totalDocs` se muestran con "Ver todos" (listado del target).
- `admin.allowCreate` → link "Nuevo {target}" a `/admin/c/{target}/create`. **Drawer inline de creación diferido: fuera de alcance** (requiere `GET /api/admin/form-meta`, `DocForm` con `prefill`+`embedded` y refresh del join).
- `toNestedFieldMeta` no tiene config → en globals el join degrada (columna id por defecto, sin Type) sin romper.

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

- [x] `JoinField` tipado y validado en `validateConfig`.
- [x] No se persiste en BD (cero cambios en casting/adaptadores; filtrado en `ensureSchema`/`knownColumns`/casting).
- [x] Endpoint/read resuelve los matches con `where`, `defaultLimit`, `defaultSort` y `maxDepth`.
- [x] Excluido de la API si `hidden` o sin permiso `read` sobre `collection`.
- [x] Shape `{docs,hasNextPage,totalDocs?}` (R5) + options `joins` en Local API y REST (`?joins[field][prop]`), `joins: false`.
- [x] Tabla Admin read-only con Type/`defaultColumns`/`allowCreate`/`disableRowTypes` (R6), joins resueltos en SSR.

## Desviaciones del contrato

- El `join` se resuelve en la capa de read de la Local API (`resolveJoins` en `operations.ts`), reutilizando `findOperation` (misma queries/parser que REST). Es la "capa interna" equivalente a la Local API de Payload (AGENTS.md/`docs/`).
- Un 403 del acceso `read` de la colección objetivo con `overrideAccess:false` se excluye como `{docs:[],hasNextPage:false}` (no rompe la lectura del doc padre, paridad Payload).
- Con `overrideAccess:true`, el override del caller se propaga a la resolución del join (paridad Payload: el override desactiva el re-chequeo de acceso).
- El `where` estático solo se valida estructuralmente en `validateConfig` (el parser de queries lo valida contra el esquema en runtime, mismo comportamiento que los `where` de REST).
- `hasNextPage` por probe `limit+1` (paridad Payload, evita count extra); `totalDocs` usa `countOperation` (mismo acceso/where).
- `hasMany` en `join` no existe como opción (siempre devuelve array), igual que Payload.
- Recursión entre joins mutuos: las queries internas usan `skipJoins` (un nivel por query); `select` y `hidden` determinan qué joins se resuelven.
- Admin: el join se resuelve en SSR solo en `[collection]/[id].astro` (los globals fetchean vía API, donde ya se resuelve). El inline drawer NO se implementa (R6, fuera de alcance).