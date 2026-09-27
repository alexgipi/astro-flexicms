# Plan Relationship Migrations — FlexiCMS

Plan para implementar la utilidad de migración por field definida en `spec.md`.

- **Última actualización:** 2026-09-26
- **Estado:** propuesta, sin implementar. El CLI global `db:migrate-hasmany-arrays` existe; la UI dev-only, la detección de drift y la migración scoped no existen.

## Estado actual verificado

- PostgreSQL espera `TEXT[]` para `relationship` simple con `hasMany: true`; `ensureColumns` añade columnas faltantes, pero no cambia el tipo de una columna existente.
- `scripts/migrate-hasmany-arrays.ts` examina fields `hasMany` configurados y convierte columnas `TEXT` legacy a `TEXT[]`, incluyendo valores escalares y literales PostgreSQL de array.
- `pnpm db:migrate-hasmany-arrays` es manual y tiene alcance global sobre los fields compatibles de la configuración actual.
- No existe un API de inspección de schema para Admin, un endpoint de migración scoped, ni control inline en el formulario.
- El Admin no debe inferir con seguridad que cualquier string que llega a un field multi es drift: el diagnóstico fiable debe basarse en el esquema de la base de datos.

## Diseño propuesto

### 1. Servicio compartido de migración

Extraer la lectura del esquema, validación del estado actual y conversión de valores a una función reutilizable en servidor. Aceptar un destino ya resuelto desde configuración (`collection`, `field`) en vez de nombres SQL libres. Soportar inicialmente PostgreSQL y la conversión single → multi de relación simple.

El servicio debe permitir:

- inspeccionar/dry-run de una columna;
- ejecutar la migración sobre una sola columna;
- ejecutar el recorrido global que ya necesita el CLI;
- responder `already-migrated`, `unsupported`, `needs-migration` o `failed` sin exponer los valores almacenados.

### 2. Detección y estado del field

Añadir una comprobación server-side para los fields relationship visibles del formulario. Comparar el tipo real de la columna con `postgresColumnType(field)`. No ejecutar una introspección por cada render de componente si puede agruparse por tabla/request. Cachear solo con invalidación segura o mantener la consulta acotada, evitando declarar como resuelta una columna que cambió durante la sesión.

No mostrar la función para MongoDB u otros adapters sin inspección/migración explícita. Los errores de introspección se presentan como “no se pudo comprobar”, no como un drift confirmado.

### 3. UI y endpoint dev-only

- Mostrar aviso inline junto al field discrepante en Admin de desarrollo.
- El botón inicia una revisión scoped, presenta el tipo actual/esperado y solicita confirmación.
- El endpoint valida nuevamente `import.meta.env.DEV`, sesión/autorización Admin, slug/path contra la config y transición soportada.
- En producción la ruta rechaza la operación incluso si se invoca directamente; no confiar solo en ocultar el control cliente.
- Al terminar, refrescar el estado del documento y la información del schema.

### 4. Seguridad y atomicidad

La operación toca datos persistentes aunque ocurra en desarrollo. Usar transacción/advisory lock si está disponible, validar tipo antes de escribir y no quitar la columna original hasta que los datos hayan sido convertidos correctamente. Las filas con literales inválidos deben impedir el cambio o quedar descritas en un resultado que permita abortar antes de aplicar.

### 5. Compatibilidad CLI

Refactorizar `scripts/migrate-hasmany-arrays.ts` para llamar el servicio compartido en modo global. Mantener su uso para despliegues; el modo Admin solo permite una tabla/field por acción. Actualizar el CLI para presentar qué va a cambiar antes de ejecutar, sin romper los comandos existentes.

## Secuencia

1. Añadir tests unitarios del parser y de la matriz de estados/tipos.
2. Implementar inspección schema PostgreSQL para una colección/field validado.
3. Extraer y probar la conversión scoped con transacción/rollback.
4. Reutilizarla desde el CLI global y comprobar que los casos existentes permanecen cubiertos.
5. Añadir endpoint Admin dev-only con comprobación de sesión/autorización y pruebas que confirmen rechazo en producción.
6. Añadir el aviso/botón inline y refresco del formulario; probar desde SSR/browser.
7. Documentar backup, limitaciones y la diferencia entre desarrollo y despliegue.

## Riesgos

- La inspección frecuente de columnas puede añadir queries en formularios con muchos relationship fields; agrupar por tabla y request.
- La operación global actual no es una base adecuada para que una acción inline migre un solo field; compartir la lógica no debe ampliar el alcance de la UI.
- Si el esquema se migra mientras hay instancias/procesos activos, puede haber lecturas/escrituras concurrentes. Aplicar lock o explicar el requisito de detener la app.
- No afirmar protección contra pérdida de datos sin probar comportamiento ante caída entre conversión y reemplazo de columna.
