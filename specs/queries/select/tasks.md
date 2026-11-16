# Tasks Select — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-27
- **Estado: R1–R22 implementadas ✔** (R8 y R14 cerradas; R16 en `Global` no soportado por el contrato)

## Fase 1 — `select` en REST (R1–R7)

- [x] `select` en REST (`?select[field]=true`) — parseado en `parseSelect` (`src/lib/select.ts`) y consumido en `[col].ts`
- [x] Modo include (`campo: true`) — solo se devuelven los campos marcados
- [x] Modo exclude (`campo: false`) — se devuelven todos menos los marcados
- [x] `select` vacío (`select: {}`) → solo `id` en el resultado
- [x] `id` siempre incluido aunque `select` lo excluya explícitamente
- [x] Aplica a list (`/api/{col}`), find-by-id (`/api/{col}/{id}`) y globals (`/api/globals/{slug}`)
- [x] Proyección a nivel de BD (SELECT de columnas / Mongo projection), no post-filtrado en memoria

### Archivos implicados

- `src/pages/api/[col].ts`, `src/pages/api/[col]/[id].ts`, `src/pages/api/globals/[global].ts`
- `src/lib/select.ts` (`parseSelect`, `knownColumns`, `resolveSelectColumns`)
- `packages/db/src/types.ts` (`ListOptions.select`), `packages/db/src/postgres.ts`, `packages/db/src/mongo.ts`

## Fase 2 — `select` anidado (R8) ✔

- [x] `select` anidado en `group` (`?select[group][number]=true`) — `coerceSelect` recursivo + `projectNested` (`src/lib/select.ts`)
- [x] `select` en `array` (subcampos de array) — cada fila conserva su posición
- [x] `select` en `blocks` — `blockType`/`blockName` nunca se recortan; bloque no resoluble sin recortar
- [x] Include/exclude decididos por nivel (`isIncludeSelect`); la columna llega si hay una hoja `true` anidada
- [x] `json` es hoja (no se recorta) y un objeto vacío no excluye nada
- [x] Proyección aplicada antes de `beforeRead` en `find`/`findByID`/`findGlobal` (`src/lib/local-api/operations.ts`)
- [x] `populate`/`defaultPopulate` anidados en los docs relacionados (`finalizeRelated` en `src/lib/populate.ts`)
- [x] Una columna en `forceSelect` no se recorta

### Archivos implicados

- `src/lib/select.ts` (`coerceSelect`, `isIncludeSelect`, `projectNested`, `projectNestedDocs`)
- `packages/db/src/types.ts` (`SelectType` recursivo)
- `src/lib/local-api/operations.ts`, `src/lib/populate.ts`
- `test/core/unit/select-nested.unit.spec.ts` (27 checks puros), `test/local-api/local-api-test.int.spec.ts` (Local API + REST)

## Fase 3 — `populate` en REST (R9–R11)

- [x] `populate` en REST (`?populate[pages][text]=true`) — parseado en `parsePopulate` (`src/lib/select.ts`)
- [x] Limita los campos de los documentos relacionados poblados
- [x] Sobreescribe `defaultPopulate` de la colección relacionada

## Fase 4 — `defaultPopulate` (R12/R13)

- [x] Propiedad `defaultPopulate` en `Collection` (`src/lib/flexi/types.ts`)
- [x] Aplica al poblar relaciones sin `populate` explícito (`src/lib/populate.ts`)
- [x] `defaultPopulate` también disponible en `Global`

## Fase 5 — `defaultPopulate` + uploads (R14) ✔

- [x] Al poblar una colección `upload`, `filename` se fuerza en la proyección (`relateForceSelect` en `src/lib/populate.ts`)
- [x] `url` (y `sizes`, si la columna viaja) se materializa en el doc poblado (`addUploadURL` en `finalizeRelated`)
- [x] `storageKey`/`storageAdapter` nunca salen del doc poblado (`stripHiddenFields`)
- [x] Cubre relaciones y campos `upload`, en docs y globals

> Verificado en `test/core/integration/upload-field-local-api.int.spec.ts`: `filename` + `url` con `populate:{media:{alt:true}}` (y sin `storageKey`), en single, `hasMany` y global.

## Fase 6 — `forceSelect` (R15) ✔

- [x] Propiedad `forceSelect` en `Collection` (`src/lib/flexi/types.ts`) — campos siempre incluidos en la proyección aunque `select` los excluya (paridad Payload: solo en `Collection`, no en Global; R16 queda como no soportado por el contrato)
- [x] Aplica a list y find-by-id (REST y Local API) — `resolveSelectColumns(known, raw, force)` en `src/lib/select.ts`, usado en `operations.ts` y en `relateSelect` para las colecciones relacionadas

## Fase 7 — Local API (R17–R22) ✔

- [x] `select` en `find({ collection, select })` — reutilizando la lógica de `parseQuery` / proyección de BD
- [x] `select` en `findByID({ collection, id, select })` y globals
- [x] Modo include / exclude (mismo contrato que REST) y `id` siempre incluido
- [x] `select` vacío (`select: {}`) → solo `id` en el resultado
- [x] `populate` en `find({ collection, populate })` — override de `defaultPopulate` por consulta
- [x] La config `defaultPopulate` de la colección relacionada aplica igualmente al poblar desde Local API (`relateSelect` compartido con REST)

> Verificado en `test/local-api/local-api-test.int.spec.ts`: `select:{}`→solo id; `select:{title:true}`→id+title; `select:{body:false}`→sin body; `populate:{users:{name:true}}`→autor solo id+name; `findGlobal` select; `select[address][city]=true`→group recortado (Local API y REST); `select[gallery][alt]=true`; `select[address][city]=false`; `populate` anidado en `site_settings.featured_post`. Joins: en modo include se resuelven si se mencionan (`select:{user_articles:true}`); en modo exclude se excluyen solo con `false` explícito.

## Notas de verificación

- `GET /api/posts?select[title]=true&select[rating]=true` → solo `id`, `title`, `rating`.
- `GET /api/posts?select[body]=false` → todos menos `body`.
- `GET /api/posts?select[address][city]=true` → solo `id` + `address: { city }`.
- `GET /api/posts?populate[users][name]=true` → relación poblada solo con `id`+`name`.
- `GET /api/posts?populate[media][alt]=true` con `depth>0` → upload poblado con `id`+`alt`+`filename`+`url` (R14).
