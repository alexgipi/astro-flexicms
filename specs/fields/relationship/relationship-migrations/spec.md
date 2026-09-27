# Spec Relationship Migrations — FlexiCMS

- **Ámbito:** detectar y ejecutar migraciones explícitas de esquema/datos para cambios compatibles de cardinalidad en fields `relationship`, con una utilidad visual disponible solo en desarrollo.
- **Última actualización:** 2026-09-26
- **Estado:** propuesta. Existe el comando global `pnpm db:migrate-hasmany-arrays`, que convierte columnas PostgreSQL legacy de `relationship`/`upload` simples `hasMany` a `TEXT[]`; no existe todavía detección de discrepancias ni UI para migrar un field individual.
- **Relacionado:** `../spec.md`, `../tasks.md`, `../plan.md`, `../../upload/storage-adapters/`.

## Contexto

La configuración de un field describe el esquema esperado, pero una colección existente puede conservar un tipo de columna anterior. Por ejemplo, al cambiar una relación simple (`TEXT`) a `hasMany: true` (`TEXT[]`), PostgreSQL puede guardar valores nuevos en la columna `TEXT` como un literal `{"id1","id2"}`. La API recibe un string en lugar de un array, por lo que el populate no puede resolver las referencias.

La migración actual es un comando manual que recorre todos los fields multi configurados. Esta sub-spec define una experiencia de desarrollo para detectar y resolver la discrepancia field por field. No convierte las migraciones en un efecto implícito de cargar la página o iniciar FlexiCMS.

## Alcance inicial

La primera migración soportada en la UI es una transición ascendente, simple → `hasMany`, para un `relationship` de destino único en PostgreSQL:

- columna esperada: `TEXT[]`;
- columna detectada: `TEXT`;
- valor legacy escalar: convertir a un array de un ID;
- literal PostgreSQL de array almacenado dentro de `TEXT`: interpretar los elementos y convertirlos a array nativo.

La conversión inversa (`hasMany` → single), los fields polimórficos (`JSONB`), migraciones MongoDB y cambios arbitrarios de tipo quedan fuera del alcance inicial. No se debe descartar información eligiendo automáticamente un elemento de un array.

## Requisitos

### R1 — Detección de discrepancias

1. El servidor puede comparar el tipo de columna persistido con el tipo esperado derivado de la configuración vigente.
2. La detección debe identificar colección/tabla, nombre/path del field, tipo actual, tipo esperado y migración compatible disponible.
3. Una discrepancia no debe cambiar datos ni esquema por sí misma. No ejecutar migraciones al arrancar la aplicación, al cargar el documento ni al renderizar el formulario.
4. Si el adapter no puede inspeccionar el esquema o la migración no está soportada, no mostrar una acción de migración engañosa; mostrar el estado como no verificable/no soportado o dejar la UI oculta.

### R2 — Utilidad de desarrollo en Admin

1. Cuando el entorno del servidor sea de desarrollo y se detecte una migración compatible, el field puede mostrar un aviso inline indicando el cambio de cardinalidad y los tipos actual/esperado.
2. El control ofrece una acción explícita (por ejemplo, **Migrar en desarrollo**) y solicita confirmación antes de modificar la base.
3. El endpoint de migración debe volver a verificar el entorno en servidor. Ocultar el botón en el cliente no es una protección suficiente: en producción, la ruta debe rechazar/no exponer la operación.
4. La operación debe estar disponible solo dentro del Admin autenticado y respetar el mecanismo de autorización de operaciones administrativas.
5. Después de migrar, el formulario refresca el documento/esquema necesario y muestra un resultado claro. Un error no debe presentar la migración como completada.
6. En producción no se muestra UI de migración ni se habilita la ruta de ejecución; el despliegue usa migraciones operativas explícitas.

### R3 — Alcance e idempotencia

1. Una acción iniciada desde un field identifica y migra únicamente su tabla/columna; no debe migrar silenciosamente otros fields.
2. Repetir una migración ya aplicada es seguro: si el tipo ya es `TEXT[]`, devolver un resultado “sin cambios”.
3. El servidor valida el field contra la configuración; no acepta nombres de tabla/columna libres como autoridad del cliente.
4. Solo se modifica el esquema/dato necesario para la transición indicada. Las referencias deben conservar su orden y multiplicidad.
5. La operación debe evitar estados parciales ante fallos. Usar transacción cuando el adapter lo permita y devolver un error accionable si no puede garantizarse la atomicidad.
6. La respuesta informa el cambio efectuado y el número de filas procesadas, sin devolver datos de documentos ni valores de referencias.

### R4 — Semántica y seguridad de datos

1. Un valor escalar no vacío se convierte en un array con ese único ID.
2. Un literal PostgreSQL array válido se convierte preservando elementos, orden y valores vacíos válidos. Los literales inválidos deben abortar la migración sin descartar el dato original.
3. `NULL` se conserva como `NULL`; un array vacío permanece vacío.
4. La migración no consulta, crea, actualiza ni elimina documentos destino: transforma la representación almacenada de la referencia.
5. La UI avisa que toda migración modifica la base local y recomienda tener un backup, aunque el flujo sea solo de desarrollo.

### R5 — CLI y reutilización

1. La lógica de conversión debe residir en una función de servidor reutilizable, compartida por el endpoint de Admin y `pnpm db:migrate-hasmany-arrays`.
2. El CLI conserva su capacidad de migrar todos los fields detectados/configurados para operaciones de despliegue y automatización.
3. El modo scoped del Admin y el modo global del CLI deben usar las mismas reglas de validación/conversión.
4. El CLI sigue siendo la vía para producción; la utilidad de Admin no es un sustituto de un proceso formal de migraciones.

## Flujo esperado

1. El servidor detecta que `posts.author` espera `TEXT[]`, pero la columna existente es `TEXT`.
2. En Admin de desarrollo aparece el aviso: «Este campo cambió de relación simple a múltiple».
3. La persona revisa el alcance, confirma la migración y el servidor vuelve a validar entorno, field y tipo actual.
4. El servidor migra solo `posts.author`, registra el resultado y responde con el número de filas procesadas.
5. El Admin vuelve a cargar el documento; el field recibe un array y puede mostrar/popular las referencias normalmente.

## Fuera de alcance

- Migraciones automáticas durante startup o lecturas/escrituras normales.
- Ejecutar SQL, scripts o comandos arbitrarios desde el navegador.
- Downgrade `hasMany` → single con selección automática de una referencia.
- Conversión simple/polimórfica `TEXT`/`TEXT[]` → `JSONB` sin una migración específica que añada el discriminante `relationTo`.
- Cambios de tipo que requieran interpretar semántica propia de un adapter externo.
