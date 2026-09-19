# Tasks Join Field — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-18
- **Estado:** **bloqueado** hasta que exista la arquitectura de Local API / capa de read reutilizable.

## Fase 0 — Bloqueante (roadmap Local API)

- [ ] Arquitectura de Local API o capa de read reutilizable para REST y Local API

## Fase 1 — Tipos y config (adelantable)

- [ ] `JoinField` en la unión (`src/lib/flexi/types.ts`)
- [ ] `validateConfig`: `collection` existe; `on` es relationship hacia esta colección; `defaultLimit`/`maxDepth` >= 0

## Fase 2 — Resolución en read

- [ ] Query `collection` con `{ [on]: { equals: id } }` + `where` + `defaultLimit` + `maxDepth`
- [ ] Acceso `read` sobre `collection`; `hidden` excluye
- [ ] Paginación (limit total) documentada y estable

## Fase 3 — Verificación

- [ ] Un `join` devuelve los docs que apuntan al documento en la API
- [ ] `where`/`defaultLimit`/`maxDepth` aplican correctamente
- [ ] Sin permiso `read` sobre `collection` no se expone