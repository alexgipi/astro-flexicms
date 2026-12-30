# Spec Relationship Field — FlexiCMS

- **Referencia:** `docs/fields/relationship.md` (Payload), adaptada a FlexiCMS.
- **Ámbito:** referencias a documentos de otras colecciones, persistencia, validación, populate por profundidad y edición desde Admin.
- **Última actualización:** 2026-12-29
- **Estado:** implementado el field relationship simple y polimórfico, `hasMany`, validación de referencias y filtros, persistencia por adapter, populate con control de lectura y picker Admin con búsqueda, dropdown y tags arrastrables para collections y globals. Las selecciones ID-only del form de edición hidratan su título al montar sin cambiar el draft. Faltan pruebas HTTP/UI completas del picker y round-trip de persistencia contra PostgreSQL y MongoDB.
- **Prerrequisitos:** `../common/spec.md` y `../../queries/depth/spec.md`.
- **Relacionado:** la relación inversa `join` se documenta en `../join/`.

## Contexto

`relationship` conecta una colección con otra. La forma simple persiste un ID o un array de IDs. La forma polimórfica conserva el discriminante de colección mediante `{ relationTo, value }`. Con profundidad positiva, FlexiCMS puede sustituir las referencias por los documentos relacionados. Esto es distinto de `upload`, que referencia documentos de colecciones upload y además ofrece preview/subida.

El discriminante vigente es `relationship`; el antiguo nombre `relation` no forma parte del contrato actual.

## Requisitos

### R1 — Tipo y forma del valor

```ts
interface RelationshipField extends FieldBase {
  type: 'relationship';
  relationTo: CollectionSlug | CollectionSlug[];
  hasMany?: boolean;
  maxDepth?: number;
  filterOptions?: Where | RelationshipFilterOptionsFunction;
  sortOptions?: SortKey[] | RelationshipSortOptionsFunction;
  admin?: AdminField & { isSortable?: boolean };
}
```

- **R1.1** `relationTo` es requerido. Un string identifica un destino simple; un array de slugs habilita destino polimórfico. Todos los destinos se validan contra las colecciones configuradas (en runtime y, si `GeneratedTypes` está aumentado por `flexicms-types.ts`, también en compilación: un slug inexistente es error de tipo).
- **R1.2** `hasMany` default `false`. Una referencia simple usa `string | null`; una relación simple multi usa `string[]`.
- **R1.3** En una referencia polimórfica, cada elemento tiene forma `{ relationTo, value }`, donde `relationTo` debe estar entre los destinos configurados y `value` es un ID string. Con `hasMany`, el valor es un array de esas referencias.
- **R1.4** `maxDepth: 0` desactiva el populate del field. Si se omite, el field utiliza la profundidad efectiva de la operación, limitada por el máximo global.
- **R1.5** `filterOptions` puede ser un `Where` o callback que devuelve `Where | boolean`; `sortOptions` puede ser una lista de `SortKey` o callback. Los callbacks se ejecutan en servidor.

**Estado:** implementado en los tipos y validación de config, incluidas relaciones polimórficas.

### R2 — Opciones de selección

| Opción | Default | Descripción | Estado |
| --- | --- | --- | --- |
| `relationTo` * | — | Colección(es) destino permitidas. | Implementado: destino simple y polimórfico. |
| `hasMany` | `false` | Permite varias referencias. | Implementado. |
| `maxDepth` | profundidad de la operación | Límite de populate de este field. | Implementado. |
| `filterOptions` | — | Restringe candidatos y referencias aceptadas al guardar. | Implementado en endpoint Admin y Local API. |
| `sortOptions` | — | Ordena candidatos del picker. | Implementado en endpoint Admin. |
| `admin.isSortable` | `true` | Permite reordenar la selección múltiple. | Implementado en el picker. |

El cliente no recibe funciones ejecutables de configuración. El endpoint Admin resuelve `filterOptions` y `sortOptions` desde la configuración del servidor.

### R3 — Configuración y validación

1. `validateConfig` requiere `relationTo`, comprueba que cada destino exista y valida `hasMany`, `filterOptions`, `sortOptions`, `admin.isSortable` y `maxDepth`. **Implementado.**
2. Create/update de Local API comprueban que los IDs referenciados existan. Se valida la cardinalidad single/multi, la forma polimórfica y que cada destino esté permitido; el recorrido incluye campos anidados. **Implementado.**
3. No hay una validación sintáctica UUID independiente: la existencia se determina consultando la colección destino. **Contrato actual.**
4. `filterOptions` se aplica al listar opciones y también al guardar referencias, para evitar que un cliente eluda el picker. **Implementado para create/update y updateMany.**
5. La validación de existencia consulta el adapter directamente. Esto verifica que el documento exista, pero no sustituye la autorización `access.read`; los resultados de lectura/populate y el picker sí aplican el acceso configurado. **Decisión actual:** no exigir permiso de lectura para crear una referencia válida, salvo que un `filterOptions` lo limite.

### R4 — Persistencia y populate

- PostgreSQL: relación simple single `TEXT`, relación simple `hasMany` `TEXT[]`; relación polimórfica `JSONB`.
- MongoDB: relación simple como string/array de strings; polimórfica como objeto/array de objetos.
- El casting conserva las formas contractuales; populate admite destinos simples y polimórficos, `hasMany`, `depth`, `maxDepth` y selección de campos del destino. El populate atraviesa `group`, `array`, `blocks` y bloques embebidos de `richText` (y contenedores presentacionales); entrar en un contenedor no consume depth, solo resolver el documento destino (`childDepth = depth - 1`). Evidencia: `test/core/unit/nested-populate.unit.spec.ts`.
- Si la operación solicita `overrideAccess: false`, populate comprueba el `access.read` del documento destino antes de devolverlo. Los destinos denegados/no encontrados se omiten (`null` en single y se excluyen del array). Cuando se omite el populate por profundidad, permanece el valor de referencia persistido.
- `ensureColumns` agrega columnas ausentes, pero no convierte automáticamente una columna `TEXT` ya existente a `TEXT[]`. Para fields simple `hasMany` que ya tenían columna `TEXT`, `pnpm db:migrate-hasmany-arrays` convierte tanto IDs escalares como literales de array PostgreSQL al array nativo; debe ejecutarse explícitamente con backup de la base.
- **Migración pendiente:** cambiar un field existente de relación simple a polimórfica cambia el tipo PostgreSQL esperado (`TEXT`/`TEXT[]` a `JSONB`); ese cambio no lo cubre la migración `hasMany`.

### R5 — Admin

- `FieldRenderer` usa `RelationshipField.svelte`, que presenta las referencias seleccionadas por título (`useAsTitle` cuando está disponible) y recurre al ID.
- Si el documento de edición trae únicamente IDs (por ejemplo, porque el field declara `maxDepth: 0`), `RelationshipField` consulta al montar el endpoint Admin con los refs seleccionados y presenta `selectedDocs`; el draft conserva los IDs. Access/filter siguen aplicándose y, si el destino no es legible, el UI mantiene el ID como fallback.
- El picker funciona tanto en campos de collections como de globals; el endpoint recibe el propietario explícito y resuelve el field en la configuración correspondiente.
- El picker presenta las selecciones como tags con edición en pestaña nueva y acción para quitar. `hasMany` permite reordenar por drag-and-drop (y con Alt+↑/↓ al enfocar un tag); `admin.isSortable: false` desactiva el reordenamiento.
- El caret abre un dropdown flotante con búsqueda y selección single/multi; los documentos seleccionados no aparecen entre las opciones. En destinos polimórficos permite elegir la colección activa. El botón `+` abre `/admin/c/{colección}/create` en una pestaña nueva.
- `POST /api/admin/relationship-field/options` devuelve destinos/opciones y títulos, aplica `filterOptions`/`sortOptions`, y usa Local API con `overrideAccess: false` para proteger candidatos y referencias seleccionadas.
- El picker envía referencias como IDs simples o `{ relationTo, value }`; el server vuelve a validar existencia y filtros al guardar.
- **Cobertura pendiente:** no hay pruebas automatizadas HTTP/UI del ciclo completo del picker (incluyendo búsqueda, filtros, orden y permisos).

## Ejemplos contractuales

### Relación simple

```ts
{ name: 'author', type: 'relationship', relationTo: 'users', maxDepth: 1 }
```

### Relación múltiple simple

```ts
{ name: 'relatedPosts', type: 'relationship', relationTo: 'posts', hasMany: true, maxDepth: 1 }
```

### Relación polimórfica

```ts
{
  name: 'featuredMedia',
  type: 'relationship',
  relationTo: ['posts', 'images'],
}
```

Un valor polimórfico single es `{ relationTo: 'images', value: 'document-id' }`; con `hasMany`, es un array de referencias con esa forma.

## Verificación y Definition of Done

- [x] Tipos/configuración para relación simple y polimórfica, `hasMany`, filtros, orden y `admin.isSortable`.
- [x] `relationTo` tipado con `CollectionSlug | CollectionSlug[]` cuando `GeneratedTypes` está aumentado (evidencia: `test/typescript/typed-local-api.check.ts`, `pnpm --dir templates/basic typecheck`).
- [x] Casting y asignación de tipos PostgreSQL/MongoDB para relaciones simples y polimórficas.
- [x] Validación de forma/cardinalidad, destinos/IDs existentes y campos anidados.
- [x] `filterOptions` aplicado a la lista de candidatos y validado al escribir.
- [x] Populate simple/polimórfico con depth, maxDepth, selección y `access.read`.
- [x] Hidratar al montar los labels de referencias ID-only en edición sin cambiar la forma del valor persistido; mantener fallback al ID si el destino no es legible.
- [x] Picker Admin con búsqueda en dropdown, selección single/multi, selector polimórfico y filtrado de las opciones ya seleccionadas.
- [x] Mostrar relaciones como tags con edición en pestaña nueva, quitar selección y reordenamiento drag-and-drop opcional; respetar `admin.isSortable: false`.
- [x] Botón `+` para crear un documento en la colección activa en una pestaña nueva.
- [x] Resolver el propietario del field en collections o globals y cubrir con prueba HTTP una relación configurada en un global.
- [x] Prueba runtime/config (`test/fields/relationship-runtime-test.int.spec.ts`) para config, casting, tipos PostgreSQL, referencias simples/polimórficas, filtros, referencias inválidas/nested y populate con acceso permitido/denegado.
- [ ] Cobertura HTTP/UI completa del endpoint/picker para búsqueda, permisos, filtros, sorting, multi-select y callbacks (hay una regresión HTTP del propietario global en `test/rest-api/endpoints-test.int.spec.ts`).
- [ ] Round-trip automatizado contra PostgreSQL y MongoDB (la prueba runtime actual no sustituye integración con los adapters reales).
- [x] Permitir que la migración `db:migrate-hasmany-arrays` convierta columnas legacy `TEXT` de relationship simple con `hasMany` a `TEXT[]`, tanto desde literal de array como desde un ID escalar.
- [ ] Definir y probar migración PostgreSQL al cambiar de simple a polimórfico.

## Decisiones de FlexiCMS

- `relationship` persiste referencias; no crea ni elimina documentos relacionados.
- La relación inversa se modela con `join`, no mediante escritura automática en el destino.
- `admin.isRelatedCollection`/`backLink` y otras vistas inversas siguen fuera de alcance.
