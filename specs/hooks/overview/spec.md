# Spec Hooks Overview — FlexiCMS

- **Referencia:** `../../../docs/hooks/overview.md`
- **Ámbito:** contrato común y reglas de ejecución de hooks server-side.
- **Última actualización:** 2026-09-27
- **Estado:** implementado y verificado. Ver `plan.md` y `tasks.md`.
- **Depende de:** `../context/spec.md`

## Contexto

Los hooks permiten ejecutar lógica propia durante el lifecycle de documentos: transformar datos, validar reglas de negocio y disparar efectos secundarios. En FlexiCMS se ejecutan exclusivamente en el servidor y reciben `req.flexicms` como instancia global.

## Requisitos

### R1 — Tipos de hooks incluidos

La primera versión cubre hooks de colecciones (incluyendo auth y `afterError`), globals, fields y el root `afterError`:

- `beforeOperation`
- `beforeValidate`
- `beforeChange`
- `beforeRead`
- `afterRead`
- `afterChange`
- `beforeDelete`
- `afterDelete`
- `afterOperation`
- `afterError` (root en config y por colección)

Hooks de autenticación de colección (solo colecciones con `auth`):

- `beforeLogin`, `afterLogin`, `afterLogout`, `afterRefresh`, `afterMe`, `afterForgotPassword`, `refresh`, `me`

Hooks de campo (`../fields/spec.md`):

- `beforeValidate`, `beforeChange`, `afterChange`, `afterRead`, `beforeDuplicate`

`beforeDelete`/`afterDelete` aplican solo a colecciones. El root `afterError` se configura en `hooks` de la config (ver Root Hooks).

### R2 — Ejecución

- Cada hook se configura como una función o array de funciones.
- Se soportan funciones síncronas y asíncronas.
- Los hooks de una misma fase se ejecutan en serie y en el orden configurado.
- Un hook puede devolver el valor transformado cuando la fase lo permita.
- Un error detiene la operación y se propaga como error de API sin persistir cambios posteriores.
- Los hooks no se envían al cliente ni se ejecutan en componentes del Admin.

**Reglas de retorno por fase:** en fases transformadoras (`beforeChange`, `beforeRead`, `afterRead`, `beforeLogin`, `afterLogin`, custom `beforeChange` de campo, etc.) cada hook recibe `args` con el valor acumulado del campo objetivo; si devuelve un valor distinto de `undefined`, este reemplaza `args[field]` para el siguiente hook y para el caller (`runTransformHooks` en `src/lib/hooks/context.ts`). En fases de efecto secundario el retorno se ignora (`runHooks`). Un hook que lance un error corta la fase y la operación; `afterError` no se omite en ese caso.

### R3 — Pipeline mínimo

Para create/update:

```text
resolve access → beforeOperation → beforeValidate → beforeChange → validate → persistencia → afterChange → afterOperation
```

`beforeChange` corre inmediatamente antes de la validación server-side, de acuerdo con `docs/hooks/collections.md` y `docs/hooks/fields.md`. Los globals siguen su propio orden (documentado en `../globals/spec.md`), donde `beforeChange` corre después de validar.

Para read:

```text
resolve access → beforeOperation → lectura → beforeRead → sanitización/read access → afterRead → afterOperation
```

Para delete:

```text
resolve access → beforeOperation → beforeDelete → persistencia → afterDelete → afterOperation
```

`access` se resuelve antes de ejecutar `beforeOperation` y cualquier otro hook que pueda revelar o modificar datos. Ningún hook puede saltarse access ni ampliar los datos autorizados.

**Orden de hooks de auth (operaciones REST implementadas en `src/lib/auth/operations.ts`):**

```text
login:           password ok → beforeLogin (transforma user) → token/sesión → afterLogin (transforma user de la respuesta)
logout:          limpieza de sesión/cookie → afterLogout
refresh-token:   nuevo token/sesión → afterRefresh (recibe token y exp)
me:              respuesta construida → afterMe (puede devolver una Response que reemplaza la respuesta)
forgot-password: email de reseteo (si aplica) → afterForgotPassword (recibe args.email)
```

Los hooks `refresh`/`me` de autorreemplazo del flujo quedan declarados en `CollectionHooks` pero su ejecución se difiere a `../collections/spec.md` (Fase 5), sin cubrirlos aquí.

### R4 — Efectos secundarios

Los hooks awaited bloquean la respuesta hasta completar. Los efectos no awaited no forman parte del contrato de consistencia de la respuesta. No se añade todavía una cola de jobs: los trabajos largos deben quedar fuera del scope de la primera implementación.

### R5 — Contexto

Todas las fases comparten el mismo objeto `context` durante una operación. Su contrato está definido en `../context/spec.md`.

### R6 — Superficie inicial

La integración inicial se realiza en las operaciones REST existentes y en la capa común que reutilicen. El root `afterError` se integra en la capa REST de errores (ver R7). Local API, GraphQL, plugins y jobs quedan fuera de alcance hasta que existan esas capas.

### R7 — Root afterError

Root Hooks no están asociados a una colección, global ni field. Se configuran a nivel de config:

```ts
defineConfig({
  // ...
  hooks: {
    afterError: [(args) => {...}],
  },
})
```

Se ejecuta cuando ocurre un error en la aplicación (recurso no encontrado, forbidden, error de hook, error de operación, etc.), antes de serializar la respuesta REST, y puede transformar el resultado/status. Recibe:

```ts
{
  error,
  context,
  graphqlResult, // undefined sin GraphQL
  req,           // incluye req.flexicms, req.context y req.user cuando esté disponible
  collection,    // undefined si el error no proviene de una operación de colección
  result,        // el objeto de error formateado, disponible en contexto REST
}
```

Los hooks se ejecutan server-side en la capa de errores de REST y no se serializan al Admin. El `afterError` de colección (configurado en `../collections/spec.md`) recibe los mismos argumentos salvo que `collection` está definido.

**Implementación (`src/lib/api/after-error.ts`).** `handleRestError({ error, config, collection?, global?, user?, context? })` normaliza el error (`APIError` → su status, violación de BD → 400, resto 500), construye `req` y corre en serie el `afterError` de colección (si la operación lo declaró) y después el root de la config. Cada retorno `{ status }` y/o `{ response|result }` se acumula en serie: el body parte de `{ errors: [{ message }] }` y las claves devueltas por los hooks se fusionan sobre él, preservando el formato REST. `req.context` de la operación que falló se reutiliza como `context` del hook. Por convención de este pase, `afterError` corre en los paths de error **lanzado** (hooks, validación server-side, operación, BD); las respuestas de error directas de 400/403/404 (`jsonError`/`forbiddenResponse`/`notFoundResponse`) no pasan por él. Pendiente: hacer que esas respuestas directas también pasen por `handleRestError` (`src/middleware.ts:153` y `src/pages/api/[col]/[id]/duplicate.ts` son los callers actuales).

## Criterios de aceptación

- [x] Existe un ejecutor común de hooks, sin duplicación entre rutas REST.
- [x] Los arrays de hooks se ejecutan en serie y respetan el orden.
- [x] Se esperan correctamente los hooks async.
- [x] Un error de hook cancela la operación y conserva el estado de la BD.
- [x] Los hooks se ejecutan solo server-side.
- [x] Las operaciones reciben un `context` compartido.
- [x] La documentación y los tipos usan `flexicms`, nunca `payload`, como instancia global.
- [x] El root `afterError` se ejecuta ante errores REST y puede transformar resultado/status.

**Evidencia:** `scripts/hooks-overview-test.ts` (26 ✓) y `scripts/context-test.ts` (28 ✓); `pnpm typecheck` y `pnpm build` en verde.

## Fuera de alcance

- Local API y GraphQL.
- Jobs y ejecución distribuida.
- Hooks del cliente o React/Svelte.
