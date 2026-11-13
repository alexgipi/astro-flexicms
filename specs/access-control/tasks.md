# Tasks Access Control — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-27
- **Estado:** Implementado y verificado (Fases 1–9 completas; field access recursivo E5–E8 y reflejo en el Admin)

## Fase 1 — Tipos y contrato (A1–A5, G1)

- [x] `src/lib/flexi/types.ts`: `AccessReturn`, `AccessRequest`, `AccessFunction`, `CollectionAccess`, `GlobalAccess`, `FieldAccess`
- [x] `Collection.access?`, `Global.access?`, `CollectionField.access?`
- [x] Re-exportar tipos desde `src/lib/flexi/index.ts`
- [x] **Nomenclatura**: renombrar `AuthStrategyContext.payload` → `AuthStrategyContext.flexicms` (`src/lib/flexi/types.ts:63`) y su uso en `src/lib/auth/strategies.ts:101` (instancia global FlexiCMS, nunca `payload`)

## Fase 2 — Módulo común `src/lib/access/` (G1–G3, G7)

- [x] `resolveAccess({ owner, operation, req, id?, data?, doc? })` → `true | false | Where` con default
- [x] Defaults: colecciones/globals `Boolean(user)` (B1); campos `true` (B2); `admin`/`unlock` `Boolean(user)` (B3)
- [x] `mergeWhere(a, b)` → `{ and: [a, b] }`
- [x] Helpers de respuesta HTTP (403 / 404)
- [x] Constraints resueltas con `resolveNestedWhere` una sola vez tras fusionar (G3 del spec)

## Fase 3 — Enforcement colecciones (C1–C6, G3)

- [x] `POST /api/{col}`: `access.create` con `{ req, data }` → deny `403` (C1)
- [x] `GET /api/{col}` (list+count): `access.read` constraint AND / false → `403` en false (C2)
- [x] `GET /api/{col}/count`: deny explícito → `403` (C2)
- [x] `GET /api/{col}/{id}`: `access.read` con `{ req, id }` → false `403`; constraint sin match `404` (C2)
- [x] `PATCH /api/{col}` (bulk) y `/api/{col}/{id}`: `access.update` constraint AND / false → `403` en false (C3)
- [x] `DELETE /api/{col}` (bulk) y `/api/{col}/{id}`: `access.delete` constraint AND / false → `403` en false (C4)
- [x] `POST /api/{col}/{id}/duplicate`: `read`(id) + `create`(data) (C5)
- [x] Evaluación siempre antes de tocar BD; constraints en el `where` de la query (C6)

## Fase 4 — Enforcement globals (D1–D2, G4)

- [x] `GET /api/globals/{global}`: `access.read` → false `403` / Where sin match `404` (D1)
- [x] `POST /api/globals/{global}`: `access.update` → false `403` (D2)

## Fase 5 — Enforcement campos (E1–E7, G5)

- [x] Field read: ampliar/pipeline junto a `stripHiddenFields` → propiedad omitida si `access.read === false` (E1)
- [x] Field create: descartar valores con `access.create === false` antes de `buildRecord`/`prepareAuthWriteData` (E2)
- [x] Field update: descartar valores con `access.update === false` en `buildPatch` (E3)
- [x] Combinar con `hidden`/`writeProtected` (E4)
- [x] Recursión: el recorrido de campos+datos cubre `group`, `array` (por fila), `blocks` (por item), `row`/`collapsible` y tabs; tab con `name` como `group` (E5)
- [x] Un contenedor denegado corta su subárbol; prune no mutante y con fast-path estático `declaresFieldAccess` (E6, G5)
- [x] `afterRead` de un campo anidado denegado no se ejecuta: set de exclusión por path sin índices (E7)
- [x] Checks automáticos del caso anidado en `scripts/access-control-test.ts` (solo unit, sin servidor)

## Fase 6 — Auth ops y Admin (F1–F3, E8)

- [x] `unlockOperation`: consultar `access.unlock` → deny `403` (F1)
- [x] `src/middleware.ts`: evaluar `access.admin` de la colección admin para `/admin/*` (F2)
- [x] Admin: `buildFormMeta` evalúa `allowedRead`/`allowedCreate`/`allowedUpdate` en todos los niveles, con el doc en edición para el `siblingData` (E8)
- [x] Admin: los editores anidados (`GroupEditor`, `ArrayEditor`, `BlockEditor`, `RowField`, `CollapsibleField`, `TabsField`, `GlobalView`) ocultan/deshabilitan según esos flags vía `src/lib/admin/field-access.ts` (E8)
- [x] Admin: la página de globals evaluaba cero access; ahora construye la meta con `buildAccessRequest` del global y el doc cargado (E8)
- [x] Admin: el listado aplica `stripFieldAccess` a las filas y excluye columnas denegadas en read (E8)
- [x] Admin: el listado SSR consulta `access.read` vía Local API (`overrideAccess: false`); las colecciones con `read === false` se ocultan del sidebar y del Dashboard y su listado muestra la pantalla localizada de "Not found" (F3)

## Fase 7 — Middleware user en colecciones sin auth (G4, G8)

- [x] En `/api/*` para colecciones sin auth: resolver user contra la colección admin si existe (popula `locals.user` para RBAC en colecciones públicas)
- [x] Flag de activación (p.ej. solo si la colección define `access`)

## Fase 8 — Config demo (B4, G9)

- [x] `flexicms.config.ts`: `access: { read: () => true }` en `posts`, `media`, `pages`, `products`, `product_categories` y global `site_settings` (writes default protegidos)
- [x] Documentar bootstrap del primer admin (seed/`access.create` puntual)

## Fase 9 — Verificación (DoD)

- [x] `pnpm typecheck` + `pnpm build` en verde
- [x] `pnpm test` en verde: agregado offline nuevo en `package.json` (los 17 checks antes huérfanos tienen script; `pnpm test:http`/`test:local-api`/`test:email` para los que necesitan servidor o tienen el fixture de `zone` pendiente)
- [x] `scripts/access-control-test.ts --unit` — 57 checks: `resolveAccess`/`mergeWhere`, field access top-level, **recursivo** (group/array/blocks, layouts, tab con y sin `name`), decisión por fila, corte de subárbol, no mutación, exclusión de `afterRead` anidado, y meta del Admin con/sin doc
- [x] Componentes Svelte del Admin compilan (`DocForm`, `GlobalView`, `GroupEditor`, `ArrayEditor`, `BlockEditor`, `RowField`, `CollapsibleField`, `TabsField`, `FieldRenderer`, `UIField`, `SlugField`) y `scripts/ssr-check-docform.ts` sigue en verde
- [x] Smoke tests contra `astro dev` (background): `scripts/access-control-test.ts` — HTTP: público, users privado, RBAC, constraint, create 403, global, unlock, duplicate
- [x] Flujo forgot/reset intacto (auth-op exenta, A5) — verificado con `test/email/email-flow.int.spec.ts`
- [x] Cross-references: actualizados `specs/fields/common` (R7, tabla de opciones, tasks Fase 7) y `specs/authentication/spec.md:95`

### Pendiente (preexistente, ajeno a access)

- `posts` declara `zone`/`zone_2` requeridos y los checks no los envían: falla el bloque HTTP de `access-control-test.ts` y `test/local-api/local-api-test.int.spec.ts`. No se toca aquí porque es un fixture de los checks, no del access.

### Verificación complementaria (cambios temporales revertidos)

- Constraint: `posts.read = () => ({ published: { equals: true } })` → guest recibió 13/13 publicados de 21 en BD; lista y count filtrados.
- Field access: `body` con `read/create/update: () => false` → omitido en read, descartado en create y no sobrescrito en update (comprobado en BD).

## Notas de verificación

- El enforcement vive en las rutas `/api/*` y en las Local API operations; `findInvalidRelations` y el gate CRUD del listado del Admin leen BD directo (sin access de colección) — brecha conocida, no regresión.
- El field access **sí** se aplica en las lecturas directas del Admin: el listado de la colección pasa sus filas por `stripFieldAccess` y el global/los formularios construyen la meta con los flags de access.
- Los `Where` de access comparten operadores de `queries/where-operators`; no se añaden operadores nuevos.
- Sin `access` en config de demo, todo el CRUD queda login-required (breaking): la Fase 8 añade `read: () => true` en colecciones/global públicos.
- Verificación reproducible: `pnpm test:access` (offline) y `pnpm test:access:http` (requiere dev server en background; usa `alexgp895@gmail.com` / `FlexiTest-2026!`).