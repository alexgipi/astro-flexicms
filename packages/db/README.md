# @flexicms/db

Adapters de base de datos de FlexiCMS (Postgres + MongoDB) y el contrato público `DatabaseAdapter` que cualquier adapter custom debe cumplir (spec `specs/database/adapter-interface/`).

## Exports

| Subpath | Contenido |
| --- | --- |
| `@flexicms/db` | Tipos del contrato (`DatabaseAdapter`, `Where`, `ListOptions`, …), factorías `postgresAdapter`/`mongoAdapter` y utilidades de esquema (`schema-diff`). |
| `@flexicms/db/capabilities` | Resolvedor único de capacidades (`adapterCapabilities`, `missingAdapterMethods`, `reportAdapterCapabilities`). |
| `@flexicms/db/postgres` · `/mongo` | Factorías y opciones específicas de cada motor. |
| `@flexicms/db/migrate` · `/schema-diff` · `/errors` | Migraciones, clasificación de cambios destructivos y errores tipados. |
| `@flexicms/db/conformance` | `runDatabaseConformance` — suite de conformance ejecutable contra cualquier adapter. |

## El contrato `DatabaseAdapter`

Todo adapter se registra vía `db` en `defineConfig()`. La factoría recibe sus opciones específicas y devuelve `DatabaseAdapter`; las opciones específicas **no** forman parte del contrato.

- **Obligatorios (R1.1):** `tableExists`, `createTable`, `ensureColumns`, `ensureIndexes`, `list`, `get`, `count`, `create`, `update`, `delete`. Sin ellos, `defineConfig()` falla con error explícito.
- **Opcionales con degradación explícita (R1.2):** `dropTable`, `listColumns`, `columnTypeOf`, `dropColumn`, `migrateTimestamps`, `distinct`, `transaction`/`beginTransaction`/`commitTransaction`/`rollbackTransaction`/`transactionAdapter`, `ensureVersionStore`/`getVersionsTableName`, `registerDirectAccessNames`, `geoCandidates`, `dropDatabase`, `ensureCompoundIndexes`. La operación que los requiere falla con error explícito o degrada de forma documentada — nunca en silencio.
- **Capacidades declaradas, no inferidas (R1.3):** flags/atributos como `nativeGeo`, `migrationDir`, `prodMigrations`, `allowIDOnCreate`, `bulkOperationsSingleTransaction`, `collections`/`globals`/`versions`. El core consulta el resolvedor de capacidades, nunca `typeof` dispersos.

Garantías semánticas (R2) de un adapter conforme:

- **R2.1** Traducción completa de `Where` (`and`/`or` anidados + operadores de `queries/where-operators`); los no soportados fallan con error explícito.
- **R2.2** `id: string | number` como identidad pública (independiente de la clave física, p. ej. `_id` en Mongo) y `createdAt`/`updatedAt` gestionados por el adapter.
- **R2.3** Geo según `nativeGeo` (nativo GeoJSON) o `geoCandidates` (candidatos bbox para la reescritura del core).
- **R2.4** Versions con envelopes dedicados (naming de `getVersionsTableName`, índices de `ensureVersionStore`).
- **R2.5** `select` con la proyección de `queries/select`.

## Ejemplo mínimo de adapter custom

Una factoría que devuelve un `DatabaseAdapter` completo en los 10 métodos obligatorios, con almacenamiento en memoria. Los métodos opcionales se añaden solo cuando el motor los soporta — su ausencia es una degradación explícita que el core reporta al inicializar.

```ts
import { randomUUID } from 'node:crypto';
import { defineConfig } from '@flexicms/core';
import type { CollectionField } from '@flexicms/core/flexi/types';
import type { DatabaseAdapter, Where } from '@flexicms/db';

// Opciones específicas del motor: NO forman parte del contrato (R3.1).
export interface MyAdapterOptions {
  someOption?: boolean;
}

export function myAdapter(_options: MyAdapterOptions = {}): DatabaseAdapter {
  // name -> Map<id, doc>
  const tables = new Map<string, Map<string, Record<string, unknown>>>();

  const rows = (name: string) => {
    let t = tables.get(name);
    if (!t) {
      t = new Map();
      tables.set(name, t);
    }
    return t;
  };

  // Traducción de Where al motor (R2.1). Aquí: matcher en memoria.
  // Un adapter real traduce al dialecto; los operadores no soportados
  // fallan con error explícito, no en silencio.
  const matches = (doc: Record<string, unknown>, where?: Where): boolean => {
    if (!where) return true;
    if (where.and && !where.and.every((w) => matches(doc, w))) return false;
    if (where.or && !where.or.some((w) => matches(doc, w))) return false;
    for (const [key, filter] of Object.entries(where)) {
      if (key === 'and' || key === 'or') continue;
      const value = doc[key];
      if (typeof filter === 'object' && filter !== null && !Array.isArray(filter)) {
        const f = filter as Record<string, unknown>;
        if ('equals' in f && value !== f.equals) return false;
        if ('not_equals' in f && value === f.not_equals) return false;
        // …resto de operadores de queries/where-operators
      } else if (value !== filter) {
        return false;
      }
    }
    return true;
  };

  return {
    // ————— Esquema (idempotente) —————
    async tableExists(name) {
      return tables.has(name);
    },
    async createTable(name, _fields: CollectionField[]) {
      rows(name); // idempotente: no rompe si ya existe
    },
    async ensureColumns() {},
    async ensureIndexes() {},

    // ————— CRUD con identidad y timestamps del adapter (R2.2) —————
    async list(name, options) {
      let docs = [...rows(name).values()].filter((doc) => matches(doc, options?.where));
      if (options?.sort) {
        for (const { field, direction } of [...options.sort].reverse()) {
          docs.sort((a, b) =>
            direction === 'asc'
              ? String(a[field] ?? '').localeCompare(String(b[field] ?? ''))
              : String(b[field] ?? '').localeCompare(String(a[field] ?? '')),
          );
        }
      }
      const offset = options?.offset ?? 0;
      docs = options?.limit != null ? docs.slice(offset, offset + options.limit) : docs.slice(offset);
      return docs;
    },
    async get(name, id) {
      return rows(name).get(String(id)) ?? null;
    },
    async count(name, where) {
      return [...rows(name).values()].filter((doc) => matches(doc, where)).length;
    },
    async create(name, data) {
      const now = new Date();
      // Identidad pública: el adapter genera el id (R2.2) — allowIDOnCreate
      // (opcional) haría que la Local API respete un id recibido.
      const doc = { ...data, id: randomUUID(), createdAt: now, updatedAt: now };
      rows(name).set(String(doc.id), doc);
      return doc;
    },
    async update(name, id, data) {
      const doc = rows(name).get(String(id));
      if (!doc) return null;
      const next = { ...doc, ...data, id: doc.id, updatedAt: new Date() };
      rows(name).set(String(id), next);
      return next;
    },
    async delete(name, id) {
      const doc = rows(name).get(String(id));
      if (!doc) return null;
      rows(name).delete(String(id));
      return doc;
    },

    // ————— Opcionales: solo los que el motor soporta (R1.2) —————
    // async dropTable(name) { … }
    // async distinct(name, field, options) { … }
    // async transaction(fn) { … } // sin él, la operación corre sin atomicidad
    // nativeGeo: true, // solo si resuelve geo de forma nativa (R1.3)
  };
}

// Registro (R3.1): el core depende solo de la interface (R3.2) y valida al
// inicializar, reportando qué capacidades opcionales faltan (R3.3).
export default defineConfig({
  db: myAdapter({ someOption: true }),
  // collections: { … }
});
```

## Auto-verificación con la suite de conformance

Cualquier adapter custom puede auto-verificarse contra las garantías R2 ejecutando `runDatabaseConformance` (`@flexicms/db/conformance`) contra su propio motor — sin vitest, con `node:assert`:

```ts
import { runDatabaseConformance } from '@flexicms/db/conformance';
import { myAdapter } from './my-adapter';

const result = await runDatabaseConformance({
  label: 'my-adapter',
  adapter: myAdapter(),
  // Opcionales del fixture:
  // uniqueName: ids serial/numérico → (base) => `my_${base}`,
  // newId: generador de ids válido para el motor (default: randomUUID),
});

if (result.failed > 0) {
  console.error(`${result.label}: ${result.failed} fallos`, result.failures);
  process.exitCode = 1;
}
```

La suite cubre CRUD con identidad/timestamps, where-operators con `and`/`or` anidados (el rechazo explícito de `all` fuera de Mongo es conforme), sort/limit/offset, `select`, `distinct`, geo según `nativeGeo`/`geoCandidates`, versions y transacciones — con las capacidades ausentes reportadas como **notas**, no fallos. Postgres y MongoDB la corren en CI (`pnpm test:db-conformance`).

## Indexes (spec `specs/database/indexes/`)

- `index`/`unique` por campo se materializan como índice single-field (Postgres `CREATE [UNIQUE] INDEX IF NOT EXISTS ${table}_${field}_idx`; Mongo `createIndex`). Los campos `orderableRank` usan índice dedicado con collation `simple`; los `point` indexan geo por defecto (`2dsphere`).
- Defaults del doc: `id`, `createdAt` y `updatedAt` quedan indexados por defecto en ambos adapters (`createdAt`/`updatedAt` se crean en `ensureIndexes`).
- Índices compuestos por colección/global: opción `indexes: [{ fields, unique? }]` (R4), materializados vía el miembro opcional `ensureCompoundIndexes` del contrato. Adapter sin el miembro → warning informativo, sin fallo.
- `unique` string single-field es **parcial** (Postgres `WHERE col <> ''`; Mongo `partialFilterExpression` no-vacío) para que un draft incompleto no reserve `''`. `unique` compuesto es plano (la combinación completa es la clave; `''`/`null` en un componente cuentan).
- Desviaciones frente a Payload:
  - **Anidados (`array`/`blocks`)**: persisten como columna JSONB única (Postgres) / array embebido (Mongo); no hay índice sobre path dotted. `validateConfig` advierte (no falla) si un campo anidado declara `index`/`unique`. La recomendación oficial es `validate` custom en el contenedor para unicidad intra-documento.
  - **`localized`**: persiste como objeto por locale; `index`/`unique` actúan sobre la columna/campo completo, no por locale. Un índice manual por path de locale se crea vía migración.