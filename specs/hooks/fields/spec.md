# Spec Field Hooks — FlexiCMS

- **Referencia:** `../../../docs/hooks/fields.md`
- **Ámbito:** hooks definidos en campos planos y anidados de colecciones y globals.
- **Última actualización:** 2026-09-20
- **Estado:** implementado y verificado.
- **Depende de:** `../overview/spec.md`, `../context/spec.md`, `../../fields/common/spec.md`, `../../access-control/spec.md`

## Requisitos

### R1 — Hooks soportados

La configuración de campo usa los hooks ya tipados en `FieldHooks`:

- `beforeValidate`
- `beforeChange`
- `afterChange`
- `afterRead`
- `beforeDuplicate`

`afterRead` ya está presente en la unión (`src/lib/flexi/types.ts`). `beforeRead` queda fuera del contrato: la doc (`docs/hooks/fields.md`) no lo contempla para campos.

### R2 — Valor y transformación

Los hooks de campo reciben el valor del campo y pueden devolver el valor transformado para continuar el pipeline. `undefined` mantiene la semántica de campo ausente; la implementación no debe convertir automáticamente `undefined` en `null`.

### R3 — Contexto del campo

Los argumentos pueden incluir:

```ts
{
  collection,
  global,
  field,
  path,
  schemaPath,
  context,
  data,
  originalDoc,
  previousDoc,
  previousValue,
  operation,
  req,
  siblingData,
  value,
  findMany,           // en afterRead
  overrideAccess,     // boolean del estado de access de la operación
  previousSiblingDoc, // en beforeChange/afterChange
  siblingDocWithLocales,
  siblingFields,
}
```

En top-level, `siblingData` es el objeto contenedor directo del campo. En campos anidados debe conservar esa misma semántica, de acuerdo con `../../access-control/spec.md`.

### R4 — Orden

Para create/update, el orden mínimo por campo es:

```text
beforeValidate → beforeChange → validación del campo → persistencia → afterChange
```

`beforeChange` corre inmediatamente antes de la validación del campo (de acuerdo con `docs/hooks/fields.md`). En la operación duplicate, `beforeDuplicate` corre antes de `beforeValidate`/`beforeChange`. Para read, `afterRead` participa en la proyección final de salida. Los hooks de campos no pueden sortear `hidden` ni `access` server-side.

### R5 — Campos compuestos

La primera implementación debe recorrer de forma recursiva `array`, `group` y `blocks`, respetando el path y el `siblingData` de cada contenedor. `row`, `tabs`, `collapsible` y `ui` deben reutilizar el mismo mecanismo cuando sean campos operativos.

### R6 — Server-only

Los hooks de campo nunca se serializan a `toClientField` ni se ejecutan en el cliente. El cliente puede ejecutar validaciones UI, pero no hooks de negocio.

### R7 — beforeDuplicate

Se invoca al duplicar un documento, por cada locale cuando haya localización, antes de `beforeValidate` y `beforeChange`. Se usa para evitar valores repetidos en campos `unique`/`required` o en sistemas externos. Recibe el `value` del campo y debe devolver un valor no duplicado. Default de Payload: los campos text `unique`/`required` reciben el sufijo "- Copy"; si el campo define su propio `beforeDuplicate`, se usa el suyo. Localization por campo queda fuera de esta spec (ver Fuera de alcance).

## Criterios de aceptación

- [x] Los hooks de campo se ejecutan en create/update/read.
- [x] Un hook puede transformar un valor antes de persistirlo.
- [x] `previousValue` está disponible en `beforeChange`/`afterChange`.
- [x] `siblingData` corresponde al contenedor directo.
- [x] Se recorren correctamente campos dentro de `group`, `array` y `blocks`.
- [x] Se cubren campos planos y anidados con tests.
- [x] Se cubre `beforeDuplicate` en la operación duplicate.
- [x] Los hooks de campo no se envían al Admin.
- [x] `access`, `hidden` y `writeProtected` mantienen precedencia sobre hooks.

## Decisiones de implementación

- **Helper común:** `src/lib/hooks/fields.ts` (`runFieldHooks(phase, options)`) implementa un único recorrido recursivo por fase. Reutiliza `buildHookRequest` de `../context` para construir `req` con `req.context === args.context` y las claves `flexicms`/`collection`/`global` de la operación.
- **Orden por campo (R4):** en create/update, por cada campo corre `beforeValidate` → `beforeChange` → validación del campo → persistencia → `afterChange` → salida. `afterRead` participa en la proyección final de salida. En duplicate, `beforeDuplicate` corre antes de `beforeValidate`/`beforeChange`.
- **Orden relativo a los hooks de colección/global:** los field hooks corren entre las fases homólogas de colección allí donde el pipeline ya las tenía:
  - Colecciones create/update: col.`beforeValidate` → field.`beforeValidate` (post defaults/slug) → col.`beforeChange` → field.`beforeChange` → validación → persistir → col.`afterChange` → field.`afterChange` (transforma el `doc` de respuesta) → strip hidden/access.
  - Globals update: col.`beforeValidate` → field.`beforeValidate` → field.`beforeChange` → validación → col.`beforeChange` (post-validación según `docs/hooks/globals.md`) → persistir → col.`afterChange` → field.`afterChange`.
  - Read: populate → strip de access → col.`beforeRead`/`afterRead` (orden existente) → field.`afterRead` → `afterOperation`.
- **Transformación y `undefined` (R2):** el retorno de cada hook reemplaza el valor del campo en su contenedor, salvo que sea `undefined` (mantiene el campo ausente; nunca se convierte a `null`). Un hook que devuelve valor puede inyectar un campo ausente en `beforeValidate`/`beforeChange`.
- **Contenedores (R3/R5):** `siblingData` es el contenedor directo: doc en top-level, objeto del `group`, cada fila de `array`/`blocks`. `row`, `collapsible` y `tabs` son contenedores virtuales: recorren sus `fields` con el mismo `siblingData`/`path` y solo anidan el `schemaPath`. `ui` no ejecuta hooks.
- **Orden padre/hijo:** determinista, padre-primero en profundidad (se recorren los hijos del contenedor tras su propio hook).
- **`previousValue`:** se deriva del `previousSiblingDoc` (o `previousDoc`/`originalDoc` como fallback) resolviendo el contenedor previo por nivel; correcto también dentro de `group`/`array`/`blocks`.
- **Access primero (R4/Fase 4):** los campos con `access` denegado ya fueron descartados por `filterFieldsByAccess` antes de cualquier field hook (nunca llegan al recorrido), y en read `stripFieldAccess`/`deniedFieldNames` los eliminan del doc de salida; el recorrido `afterRead` recibe `excluded` con esos nombres y **no ejecuta** sus hooks ni puede reintroducirlos.
- **`beforeDuplicate` (R7):** corre una vez (sin localization) sobre la copia del documento (`base`) antes del bucle de colisiones en `duplicate.ts`. Los campos que definen su propio `beforeDuplicate` se excluyen del sufijo "- Copy" automático.
- **Server-only (R6):** los hooks solo se ejecutan en los handlers REST (`src/pages/api/**`). `toClientField` nunca serializa `hooks` ni `access` al Admin.
- **Exit paths:** en PATCH/DELETE bulk el `try/catch` por fila existente también aísla errores de field hooks (formato `Document <id>: …`); en operaciones por ID y POST el error se propaga al catch del handler y lo maneja `handleRestError`.

## Fuera de alcance

Localization por campo, GraphQL y componentes custom.
