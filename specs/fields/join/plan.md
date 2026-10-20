# Plan Join Field — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para completar las brechas.

- **Última actualización:** 2026-10-20
- **Estado:** ✅ Local API y prefill contextual implementados y verificados; ⚠️ Admin actual conserva Type/enlaces; drawer, Edit y tabla sin Type especificados en `specs/admin/form-drawer/`, pendientes de implementación.
- **Prerrequisitos:** infraestructura común, `relationship` (lado directo), capa de queries + auth y Local API (G2).

## Estado actual (implementado)

- `join` existe en `src/lib/flexi/types.ts` (tipo virtual) y está resuelto en la capa de read de la Local API.
- La capa de read reutilizable (Local API) resuelve "docs que apuntan a este id" vía `findOperation` (`src/lib/local-api/operations.ts`).

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | `JoinField` en la unión con `collection`/`on`/`where`/`defaultLimit`/`defaultSort`/`maxDepth`/`admin` | R1/R6 | Tipado ✔ |
| G2 | Capa de read reutilizable (Local API) | R4 | Bloqueante resuelto ✔ |
| G3 | `validateConfig` de `on`/`collection`/límites/`where`/sort/columnas | R3 | Config inválida ✔ |
| G4 | Resolución en read (pag., where, populate, acceso) | R4 | API ✔ |
| G5 | Shape `{docs,hasNextPage,totalDocs?}` + options `joins` | R5 | Parity ✔ |
| G6 | Admin: tabla read-only (Type, `defaultColumns`, `allowCreate`, `disableRowTypes`) | R6 | Admin ✔ |
| G7 | Columnas relación renderizan `useAsTitle`; globals admin SSR; populate sin secrets | R6 | Admin+seguridad ✔ |
| G8 | Crear un documento desde `allowCreate` debe preseleccionar la relación `on` con el ID del padre persistido, validando el contexto server-side | R6 | Implementado ✔ |
| G9 | Reemplazar Type/enlaces por columnas de datos + Edit; create/edit en drawer y refresh inline | `specs/admin/form-drawer/` | Contrato definido; pendiente |

## Enfoque implementado

- **G2**: la Local API (spec `../local-api`) es la capa de read reutilizable; REST delega en ella.
- **G1/G3**: `JoinFieldType` en la unión; `validateFieldConfig` (strings, límites >= 0, `where` estructural) y `validateJoinTargets` (colección existe, `on` es `relationship`/`upload` de esa colección cuyo `relationTo` incluye la colección actual; `defaultSort`/`admin.defaultColumns` contra columnas conocidas del target).
- **G4/G5**: `resolveJoins` en `operations.ts` — para cada doc, `findOperation({ collection: join.collection, where: { and: [on:equals/contains(id), field.where?, joins[field].where?] }, limit: joins[field].limit ?? defaultLimit ?? 10 (+1 probe para hasNextPage), sort: joins[field].sort ?? defaultSort (vía `parseSortParam`), depth: maxDepth ?? 0, pagination: false, skipJoins: true })`. `count: true` → `countOperation` para `totalDocs`. `joins: false`/`skipJoins` corta toda la resolución. El `where` y el acceso se combinan con el del read padre (mismo parser de queries / `opAccess`). Un 403 del acceso del objetivo se traduce a `{docs:[],hasNextPage:false}`, no rompe el doc. REST: `parseJoins` (`?joins[field][prop]`) + `joins=false`.
- **G6**: `form-meta.ts` calcula `joinTypeLabel` (label del target), `joinColumns` (join.admin.defaultColumns → target.admin.defaultColumns → fallback del listado, excl. join/ui/hidden) y `disableRowTypes`/`allowCreate`; `JoinField.svelte` pinta la tabla read-only con enlaces y "Nuevo {target}". SSR en `[collection]/[id].astro` con `resolveJoins` + user del admin (los globals fetchean por API client-side). `field-form.ts` nunca serializa el join al body.
- **G7**: cada columna de join lleva `useAsTitle` (definido por el campo relación del target → `admin.useAsTitle` de la colección destino); `JoinField` renderiza con preferencia `useAsTitle` → `id` (espejo de `CollectionView.renderRelation`). `resolveJoins` acepta `depth` override para el admin (`depth: 1` en `[collection]/[id].astro` y `g/[global].astro`; este último pasa `initial` a `GlobalView`, que deja de fetchear on-mount). `populate.ts` strippea los campos ocultos de la colección referenciada (`password`, `_verificationToken`…), que antes viajaban enteros a depth ≥1.
- **G7**: cada columna de join lleva `useAsTitle` (definido por el campo relación del target → `admin.useAsTitle` de la colección destino); `JoinField` renderiza con preferencia `useAsTitle` → `id` (espejo de `CollectionView.renderRelation`). `resolveJoins` acepta `depth` override para el admin (`depth: 1` en `[collection]/[id].astro` y `g/[global].astro`; este último pasa `initial` a `GlobalView`, que deja de fetchear on-mount). `populate.ts` strippea los campos ocultos de la colección referenciada (`password`, `_verificationToken`…), que antes viajaban enteros a depth ≥1.
- **G8**: `JoinField` envía `joinField`, `joinParentCollection` y `joinParentId` a la ruta de create. `create.astro` vuelve a resolver el Join desde config, lee el padre con `overrideAccess: false` y pasa a `DocForm.initial` la relación `on` del hijo. `buildJoinCreatePrefill` valida target, path, `relationTo`, `allowCreate` y produce la forma de referencia apropiada (single/hasMany/polimórfica); el API normal valida y persiste la referencia en el hijo.

## Orden ejecutado (según el orden sugerido)

1. ✔ Arquitectura de Local API / capa de read reutilizable (spec previa).
2. ✔ Tipos + validación de config.
3. ✔ Resolución en read con paginación y acceso.
4. ✔ Parity shape/options (R5) + Admin tabla y creación contextual (R6).

## Brechas pendientes

- **Drawer inline y edición**: definidos en `specs/admin/form-drawer/`; falta resolver el formulario destino con access, embebido sin navegación y refresco del Join. El runtime actual conserva enlaces/ruta standalone hasta completar esa implementación.

## Riesgos (mitigación aplicada)

- Rendimiento N+1 si se resuelve un `join` grande por documento: acotado por `defaultLimit` (default 10). `hasNextPage` usa probe `limit+1` (sin count extra salvo `count:true`). Documentado en `resolveJoins`.
- El `where` combinado mantiene el parser de queries sin divergencias (se reutiliza `findOperation`).
- Recursión entre joins mutuos: cortada con `skipJoins: true` en las queries internas (la resolución de joins corre solo un nivel por query).
