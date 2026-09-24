# Spec Global Hooks — FlexiCMS

- **Referencia:** `../../../docs/hooks/globals.md`
- **Ámbito:** hooks asociados a un `Global` singleton.
- **Última actualización:** 2026-09-20
- **Depende de:** `../overview/spec.md`, `../context/spec.md`, `../../access-control/spec.md`

## Requisitos

### R1 — Configuración

`Global` puede declarar:

```ts
hooks?: {
  beforeOperation?: GlobalHook[]
  beforeValidate?: GlobalHook[]
  beforeChange?: GlobalHook[]
  beforeRead?: GlobalHook[]
  afterChange?: GlobalHook[]
  afterRead?: GlobalHook[]
}
```

### R2 — Operaciones

Los hooks se ejecutan en GET y POST de `/api/globals/{global}`:

- `beforeOperation` al inicio.
- En update: `beforeValidate` antes de la validación server-side y `beforeChange` inmediatamente después de validar y antes de persistir (`beforeValidate → validate → beforeChange`).
- `afterChange` tras persistir.
- `beforeRead` y `afterRead` en lectura.
- Un global no tiene `id` de documento proporcionado por el usuario; el slug identifica el recurso.

### R3 — Transformaciones

`beforeValidate` y `beforeChange` pueden devolver los datos transformados. `afterChange` recibe el documento resultante y el documento previo. `afterRead` puede transformar la salida, pero no puede reintroducir campos eliminados por `hidden` o `access`.

### R4 — Argumentos

Los hooks reciben, según la fase:

```ts
{
  global,
  context,
  data,
  doc,
  originalDoc,
  previousDoc,
  operation,
  req,
  query,     // en afterRead
  findMany,  // en afterRead (útil en versiones)
}
```

### R5 — Access y errores

El access del global se evalúa antes de ejecutar la operación. Los errores se serializan con el formato REST común y no dejan una actualización parcial.

## Decisiones de implementación

- **Helper común:** `src/lib/hooks/globals.ts` (`createGlobalOpCtx`, `globalHookArgs`, `runGlobalEffect`, `runGlobalTransform`, `runGlobalReadTransform`), mismo patrón que `src/lib/hooks/collections.ts`.
- **Access primero:** en POST el access y `filterFieldsByAccess` se resuelven **antes** de los hooks, usando `writeBody`. Los hooks no pueden eludir ni ampliar el access.
- **beforeOperation es effect-only:** su retorno se ignora; recibe `args: { depth }` (GET) o `args: { body }` (POST).
- **Pipeline update:** `beforeValidate` (transforma `data`, `originalDoc` = doc existente) → validación server-side → `findInvalidRelations` → `beforeChange` (transforma `data` **después** de validar, según `docs/hooks/globals.md`) → persistir (upsert: update → create) → `afterChange` (transforma `doc`, `previousDoc` = doc previo; la respuesta usa el doc transformado, la BD conserva el persistido) → strip hidden/access. En el primer write (upsert-create) `originalDoc`/`previousDoc` están ausentes. La comprobación de relaciones corre antes de `beforeChange` como pre-persistencia (paridad con collections).
- **beforeRead/afterRead:** `beforeRead` corre por documento **antes** de populate y del strip de campos ocultos (ve el doc completo). `afterRead` corre **después** de `stripFieldAccess` (`findMany: false`); no puede re-añadir campos ocultos.
- **No `afterOperation` ni delete:** `GlobalHooks` solo define las 6 fases de `docs/hooks/globals.md`.
- **Errores:** un hook que lanza corta la operación (no persiste) y el error lo maneja `handleRestError({ global, … })` (formato `{ errors }`).

## Criterios de aceptación

- [x] Se pueden configurar hooks en un global.
- [x] GET ejecuta `beforeRead` y `afterRead`.
- [x] POST ejecuta `beforeValidate`, `beforeChange` y `afterChange`.
- [x] Los hooks pueden transformar datos antes de persistir.
- [x] `afterChange` recibe `doc` y `previousDoc`.
- [x] Access se evalúa antes de leer o actualizar.
- [x] El contexto se comparte entre todos los hooks de la operación.
- [x] Hay tests para lectura, actualización, transformación y error.

## Fuera de alcance

Versiones de globals, Local API, GraphQL y localization.
