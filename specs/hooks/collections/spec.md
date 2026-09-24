# Spec Collection Hooks — FlexiCMS

- **Referencia:** `../../../docs/hooks/collections.md`
- **Ámbito:** hooks asociados a una `Collection` y a sus operaciones de documentos.
- **Última actualización:** 2026-09-20
- **Depende de:** `../overview/spec.md`, `../context/spec.md`, `../../access-control/spec.md`

## Requisitos

### R1 — Configuración

`Collection` puede declarar:

```ts
hooks?: {
  beforeOperation?: CollectionHook[]
  beforeValidate?: CollectionHook[]
  beforeChange?: CollectionHook[]
  beforeRead?: CollectionHook[]
  afterChange?: CollectionHook[]
  afterRead?: CollectionHook[]
  beforeDelete?: CollectionHook[]
  afterDelete?: CollectionHook[]
  afterOperation?: CollectionHook[]
  afterError?: CollectionHook[]

  // Hooks de auth (solo colecciones con `auth`): para auth-enabled collections
  beforeLogin?: CollectionHook[]
  afterLogin?: CollectionHook[]
  afterLogout?: CollectionHook[]
  afterRefresh?: CollectionHook[]
  afterMe?: CollectionHook[]
  afterForgotPassword?: CollectionHook[]
  refresh?: CollectionHook[]
  me?: CollectionHook[]
}
```

Los hooks son server-only y no forman parte de `toClientField` ni de ninguna configuración enviada al Admin.

### R2 — beforeOperation

Se ejecuta al inicio de create, read, update o delete. Puede observar el contexto y modificar argumentos internos antes de continuar. No puede eludir access control.

### R3 — beforeValidate

Se ejecuta en create y update antes de la validación server-side. Recibe el `data` entrante y puede devolver una transformación. En update, `data` puede ser parcial y `originalDoc` contiene el documento existente.

### R4 — beforeChange

Se ejecuta durante create y update inmediatamente antes de la validación server-side (después de `beforeValidate`) y antes de persistir. Puede transformar el `data` que se guardará. En create el ID puede no existir todavía; en update debe consultarse `originalDoc`.

### R5 — afterChange

Se ejecuta después de persistir create/update y recibe `doc` persistido y `previousDoc` cuando exista. Sus transformaciones no reescriben automáticamente la BD; se reservan para la respuesta o side effects según la capa de operaciones.

### R6 — read hooks

`beforeRead` recibe el documento antes del pipeline final de salida. `afterRead` se ejecuta antes de devolverlo al consumidor. La eliminación de campos ocultos y el field access no pueden ser deshechos por un hook posterior.

### R7 — delete hooks

`beforeDelete` recibe el ID y el documento objetivo cuando esté disponible. `afterDelete` recibe el documento eliminado. Los valores devueltos por `beforeDelete` se ignoran.

### R8 — afterOperation

Se ejecuta al finalizar una operación exitosa. Si una operación falla, no se garantiza su ejecución; el tratamiento de errores pertenece a la capa de operaciones/API.

### R9 — argumentos comunes

Los hooks reciben según la fase:

```ts
{
  collection,
  context,
  data,
  doc,
  originalDoc,
  previousDoc,
  id,
  operation,
  req,
  query,
}
```

Los hooks de auth y de error añaden argumentos propios según su fase (ver R10–R12): `token`, `user`, `exp`, `response`, `args`, `error`, `graphqlResult` y `result`. Los valores no aplicables son `undefined`.

### R10 — afterError (colección)

Se ejecuta cuando ocurre un error en una operación de la colección, antes de serializar la respuesta REST. Su salida puede transformar el objeto de resultado/status. Recibe los mismos argumentos que el root `afterError` (ver `../overview/spec.md` R7) con `collection` definido: `error`, `context`, `graphqlResult` (siempre `undefined` sin GraphQL), `req`, `collection` y `result`.

### R11 — Hooks de auth

Solo aplican a colecciones con `auth` y se integran en las rutas REST existentes (`login`, `logout`, `refresh-token`, `me`, `forgot-password`). Argumentos según docs:

- **`beforeLogin`** — corre durante `login` cuando las credenciales son válidas, antes de generar el token. Recibe `{ collection, context, req, user }`. Puede modificar el `user` devuelto o lanzar un error para denegar el login.
- **`afterLogin`** — corre tras un `login` exitoso. Recibe `{ collection, context, req, token, user }`. Puede modificar el `user` devuelto.
- **`afterLogout`** — corre después de `logout`. Recibe `{ collection, context, req }`. Su retorno se descarta.
- **`afterRefresh`** — corre tras `refresh-token` exitoso. Recibe `{ collection, context, exp, req, token }`.
- **`afterMe`** — corre después de la operación `me`. Recibe `{ collection, context, req, response }`, donde `response` es la respuesta a devolver.
- **`afterForgotPassword`** — corre tras un `forgotPassword` exitoso. Recibe `{ args, collection, context }`. Su retorno se descarta.
- **`refresh`** — puede reemplazar el comportamiento por defecto de `refresh-token`. Recibe `{ args, user }`. Si devuelve un valor, la operación no ejecuta su lógica interna.
- **`me`** — puede reemplazar el comportamiento por defecto de `me`. Recibe `{ args, user }`. Si devuelve un valor, la operación no ejecuta su lógica interna.

### R12 — requisitos de auth y errores

- Los hooks de auth solo se ejecutan en colecciones con `auth`; sin `auth`, las rutas correspondientes no existen y los hooks no aplican.
- El token de `afterLogin`/`afterRefresh` y `exp` son los generados por la operación; se respeta `removeTokenFromResponses` de la config auth.
- `refresh` y `me` son hooks de reemplazo: devolver un valor detiene el flujo por defecto del endpoint.

## Criterios de aceptación

- [x] Los hooks se pueden configurar en una colección.
- [x] Se ejecutan en create, read, update y delete REST.
- [x] `beforeValidate` y `beforeChange` pueden transformar datos.
- [x] `afterChange` recibe el documento persistido.
- [x] `beforeDelete` y `afterDelete` se ejecutan en delete por ID y bulk con semántica documentada.
- [x] `access` se evalúa antes de exponer datos o persistir cambios.
- [x] Los errores de hooks usan el formato REST `{ errors: [{ message }] }`.
- [x] `afterError` de colección se ejecuta ante errores y puede transformar resultado/status.
- [x] Los hooks de auth se ejecutan en `login`, `logout`, `refresh-token`, `me` y `forgot-password`.
- [x] `refresh` y `me` pueden reemplazar el flujo por defecto del endpoint: devolver una `Response` o valor plano detiene la lógica interna; `undefined` mantiene el flujo por defecto.
- [x] Se cubren create, update, read, delete, auth y errores con tests.

## Decisiones de implementación

- **Helper común:** se centraliza el pipeline en `src/lib/hooks/collections.ts` (`createCollectionOpCtx`, `collectionHookArgs`, `runCollectionEffect`, `runCollectionTransform`, `runCollectionReadTransform`). `createCollectionOpCtx` construye `req` (con `req.flexicms`) y reutiliza un `HookContext` externo si existe.
- **Access primero:** en create/update el access y `filterFieldsByAccess` (writeProtected) se resuelven **antes** de los hooks, usando `writeBody` (body filtrado, no la data post-hook). Los hooks no pueden eludir ni ampliar el access.
- **beforeOperation es effect-only:** su retorno se ignora; recibe `{ body }`/`{ where }`/`{ id }`/`{ options, depth }`.
- **Pipeline create/update:** `beforeValidate` (transforma `data`) → defaults/slug → `beforeChange` (transforma `data`, inmediatamente antes de validar) → validación → `prepareAuthWriteData` → persistir → `afterChange` (transforma `doc`; la respuesta usa el doc transformado, la BD conserva el persistido) → hidden/access → `afterOperation` (effect-only, `result` = doc/docs finales). En update, `originalDoc`/`previousDoc` son la fila antes del cambio.
- **Bulk semantics:** en PATCH/DELETE de colección los hooks corren por fila con `try/catch` por fila; el error de un hook de una fila se reporta en `errors` (formato `Document <id>: …`) sin abortar el resto. En operaciones por ID (GET/PATCH/DELETE `/[id]`) y POST, el error se propaga al catch del handler y lo maneja `handleRestError` (incluye `afterError` de colección).
- **beforeRead/afterRead:** `beforeRead` corre por documento **antes** de populate y del strip de campos ocultos (ve el doc completo). `afterRead` corre **después** de `stripFieldAccess`; no puede re-añadir campos ocultos.
- **Ruta `count`:** queda **sin hooks de colección** (decisión documentada, ver `src/pages/api/[col]/count.ts`).
- **Ruta `duplicate`:** subset `beforeOperation('duplicate')` + `afterChange` (transforma `doc`) + `afterOperation`.
- **Transacciones:** se conserva el comportamiento actual del adaptador; no hay transacciones explícitas en bulk (el try/catch por fila ya aísla fallos).
- **Auth hooks:** se ejecutan en `src/lib/auth/operations.ts` vía `withHookContext`. `refresh`/`me` corren al inicio de la operación (tras los checks de estrategia): si un hook devuelve una `Response` o valor plano, se serializa y **no** se ejecuta la lógica interna; si todos devuelven `undefined`, continua el flujo por defecto. El resto de hooks de auth (`beforeLogin`, `afterLogin`, `afterLogout`, `afterRefresh`, `afterMe`, `afterForgotPassword`) se ejecutan en la fase correspondiente según `docs/hooks/collections.md`.

## Fuera de alcance

- Root hooks (el root `afterError` se cubre en `../overview/spec.md`).
- `beforeDuplicate` (hook de campo, se cubre en `../fields/spec.md`).
- Local API y GraphQL.
