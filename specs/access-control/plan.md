# Plan Access Control — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`).

- **Última actualización:** 2026-09-17
- **Estado:** Sin implementar — se planifica contra el estado actual del repo.

## Estado actual (sin access control)

- `Collection`/`Global`/`CollectionField` (`src/lib/flexi/types.ts`) **no tienen** `access`.
- El CRUD REST es abierto: solo hay guardas de auth flows y CORS. `specs/authentication/spec.md:95` deja el access granulado como pendiente ("este spec solo plumb-ea `locals.user`"). `specs/fields/common` R7 tiene field access **bloqueado** hasta auth.
- Ya existe la infraestructura que el access reutiliza:
  - `locals.user`/`locals.strategy`/`locals.sid` resueltos por `src/middleware.ts` (`resolveRequestUser`, `src/lib/auth/strategies.ts`).
  - `Where`/`FieldFilter`/`Operator` (`src/lib/db/types.ts`), `parseWhere` (`src/lib/parse-where.ts`), `resolveNestedWhere` (`src/lib/nested-where.ts`).
  - `stripHiddenFields`/`hiddenFieldNames`/`writeProtectedFieldNames` (`src/lib/auth/fields.ts:248`) para el pipeline de campos.
  - Rutas a instrumentar: `src/pages/api/[col].ts`, `api/[col]/[id].ts`, `api/[col]/count.ts`, `api/[col]/[id]/duplicate.ts`, `api/globals/[global].ts`, `api/[col]/unlock.ts` (vía `unlockOperation` en `src/lib/auth/operations.ts`).
- `flexicms.config.ts` no define `access` → aplicar el default `Boolean(user)` (B1) volvería todo login-required (breaking).

## Brechas frente al contrato

| #   | Brecha                                                                  | Requisito | Prerrequisito |
| --- | ----------------------------------------------------------------------- | --------- | ------------- |
| G1  | Sin tipos de access ni props `access` en Collection/Global/CollectionField | A1–A5     | —             |
| G2  | Sin default access aplicado (hoy open CRUD)                             | B1–B4     | G1            |
| G3  | Sin enforcement en rutas CRUD (list/count/findByID/create/update/delete/duplicate) | C1–C6 | G1, G2    |
| G4  | Sin enforcement en globals                                              | D1–D2     | G1, G2        |
| G5  | Sin field access en pipelines create/read/update                        | E1–E4     | G1            |
| G6  | `unlock` sin `access.unlock`; `admin` sin `access.admin` en el gate     | F1–F2     | G1            |
| G7  | Sin módulo común `src/lib/access/` (`resolveAccess`, `mergeWhere`)      | G1        | G1            |
| G8  | `resolveRequestUser` devuelve `user: null` en colecciones sin auth      | G4        | —             |
| G9  | Config demo sin `access` → breaking del sitio público (requiere B4)     | B4        | G2            |

## Enfoque de implementación (por capas)

1. **Capa contrato (G1)** — `src/lib/flexi/types.ts`: `AccessReturn`, `AccessRequest`, `CollectionAccess`, `GlobalAccess`, `FieldAccess`, `AccessFunction`; añadir `access?` a `Collection`, `Global`, `CollectionField`. Re-exportar desde `src/lib/flexi/index.ts`.
2. **Capa default (G2)** — en `src/lib/access/resolve-access.ts`: si `owner.access?.<op>` falta → `({ req: { user } }) => Boolean(user)` para colecciones/globals, `true` para campos, `Boolean(user)` para `admin`/`unlock`. No validar funciones en `validateConfig` (no es posible); opcional: warning si `access` no es objeto.
3. **Capa helpers (G7)** — `src/lib/access/` con `resolveAccess`, `mergeWhere`, helpers de respuesta HTTP (`403`, `404`, lista vacía).
4. **Capa colecciones (G3)** — instrumentar:
   - `[col].ts`: `POST` → access.create (403); `GET` (list+count) → access.read constraint/false; `PATCH`/`DELETE` bulk → constraint AND en el where (C3/C4).
   - `[col]/[id].ts`: `GET` → access.read (false → 404); `PATCH`/`DELETE` → access.update/delete (false → 404).
   - `[col]/count.ts`: access.read (false → `totalDocs: 0`).
   - `[col]/[id]/duplicate.ts`: access.read(id) + access.create(data).
   - Fusionar access con `where` del request **antes** de `resolveNestedWhere` único (G3 del spec).
5. **Capa globals (G4)** — `globals/[global].ts`: `GET` → read (false→404), `POST` → update (false→403).
6. **Capa campos (G5)** — pipelines:
   - create: filtrar campos con `access.create === false` antes de `buildRecord` (E2).
   - update: filtrar en `buildPatch` (E3).
   - read: ampliar `stripHiddenFields` o un paso nuevo que evalúe `access.read` por campo y omita los denegados (E1), aplicado a respuestas de list/count/findByID/globals.
7. **Capa auth ops (G6)** — `unlockOperation`: consultar `access.unlock` (403 si deny); `src/middleware.ts`: evaluar `access.admin` de la colección admin para `/admin/*` (F2).
8. **Capa middleware user (G8)** — en `/api/*`, si la colección destino no tiene auth y existe colección admin, intentar `resolveRequestUser` contra la admin para poblar `locals.user` (permite RBAC en colecciones públicas). Marcar con flag para poder desactivar si el coste importa.
9. **Capa config demo (G9)** — `flexicms.config.ts`: añadir `access: { read: () => true }` (mínimo read público) a `posts`, `media`, `pages`, `products`, `product_categories` y `site_settings` (global); writes siguen login-required por default. Documentar el cambio en el spec.

## Orden sugerido

1. G1 (tipos) → 2. G7 (helpers) → 3. G2 (default) → 4. G3/G4 (enforcement colecciones + globals) → 5. G5 (campos) → 6. G6 (unlock/admin) → 7. G8 (middleware user) → 8. G9 (config demo) → 9. Verificación.

## Dependencias a añadir

- Ninguna. Todo es código core (`src/lib/access/`) + cambios en rutas/middleware existentes.

## Riesgos

- **Breaking**: default `Boolean(user)` vuelve el CRUD actual (abierto) login-required. Mitigado con G9 (demo público en config) y documentación en spec (B4).
- **Bootstrap del primer admin**: con default denegado, crear el primer usuario requiere `access.create` puntual o seed. Documentado.
- **Middleware G8**: resolución de token en colecciones sin auth añade coste + una consulta por request. Mitigar con flag (solo si colección tiene `access`) y nunca en rutas sin access.
- **Field read en populate**: populate lee las relaciones directamente desde BD (sin access). Para filtrar bien, el `access.read` de campos debe aplicarse en la respuesta final (sobre el doc ya poblado), no durante el populate. Aceptado como comportamiento (las relaciones pobladas se cortan por la puerta de colección).
- **Bulk + constraints**: PATCH/DELETE bulk ya iteran docs matcheados; al AND-mergear access en el where, docs no permitidos quedan fuera (C3/C4) — sin cambios de código de bucle.
- **`Where` de access mal formado**: si una access fn devuelve un `Where` con campos inexistentes, fallaría la query. Decisión: envolver errores en 500 con mensaje claro en desarrollo (mismo patrón que el resto del API).
- **Admin sin evaluar (F3)**: el panel sigue leyendo BD directo; la reflexión de permisos se posterga. No es una regresión, es el estado conocido.

## Notas de verificación

- `pnpm typecheck` + `pnpm build` (Astro) en verde.
- Smoke tests contra `astro dev` (background, `.astro/dev.log`):
  - Colección pública: GET de `posts` sin token → `200` con docs (tras G9).
  - Colección con auth: GET `/api/users` sin token → lista vacía; con token → `200`.
  - RBAC: `access.read: ({ req }) => req.user.role === 'admin'` → guest y no-admin vacío; admin `200`.
  - Constraint: `access.read: () => ({ isPublic: { equals: true } })` → solo docs publicados.
  - Create: `access.create: () => false` → `403`; field create `false` → campo no persistido.
  - Field read `false` → propiedad ausente en la respuesta.
  - Global: read deny → `404`; update deny → `403`.
  - `unlock`: sin `access.unlock` permitido → `403`.
  - `duplicate`: sin read → `404`; sin create → `403`.
- El flujo forgot/reset (ya probado) no debe verse afectado (auth-op exenta, A5).

## Desbloqueos posteriores

- `specs/local-api`: este access será el default de `flexicms.find/create/update/delete` con opción `overrideAccess: false` (mismo contrato Payload), y `req.flexicms` (la instancia global FlexiCMS) se expondrá en Hooks/access cuando exista la capa. Nomenclatura FlexiCMS: `flexicms`/`getFlexicms`, nunca `payload`.
- Enforcement recursivo de field `access` con `group`/`array`/`blocks`: el contrato (`siblingData` = contenedor directo) queda fijado en A6; el recorrido por path quedará bloqueado por esos field types (specs per-field pendientes), espejo de `queries/select` R8.