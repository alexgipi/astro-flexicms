# Tasks Upload Field — FlexiCMS

Checklist del field referencial. La subida del binario está en `../../upload/tasks.md`.

- **Última actualización:** 2026-09-26
- **Estado:** tipo/config, persistencia/populate y picker/modal implementados. La subida rápida captura campos requeridos con control compatible (escalares y `json`) y bloquea `array`, `blocks`, `group`, `relationship` y `upload`; `unique` con `hasMany` se rechaza. La cobertura Local API, HTTP y de componentes está cerrada.

## Fase 1 — Tipo y validación

- [x] Discriminante `upload` y mapping escalar legacy (`image → upload`).
- [x] Añadir `relationTo`, `hasMany`, `minRows`, `maxRows`, `maxDepth`, `filterOptions`, `displayPreview` y `admin.isSortable` al tipo.
- [x] Actualizar config serialization/sanitize/client field.
- [x] Validar que cada destino exista y tenga `upload` habilitado.
- [x] Definir que `unique` no es compatible con `hasMany` y hacer que `validateConfig` rechace esa combinación.

## Fase 2 — Persistencia y populate

- [x] Validar formas single, polymorphic, hasMany y min/max.
- [x] Ajustar casting/DB para formas polimórficas/multi y preservar IDs string en single; PostgreSQL usa `TEXT[]` para upload escalar `hasMany` y `JSONB` para destinos polimórficos.
- [x] Resolver populate por depth con access `read` del documento destino.
- [x] Alinear `filterOptions` entre validation server-side y endpoint/picker, incluyendo campos anidados.

## Fase 3 — Admin

- [x] Implementar picker para single y multi, incluyendo destinos polimórficos.
- [x] Renderizar preview vía URL protegida y `displayPreview`.
- [x] Aplicar `filterOptions`, `minRows`/`maxRows` y sorting.
- [x] Añadir subida nueva desde el field reutilizando el create normal de la colección destino y seleccionar el documento creado.
- [x] Ocultar la acción sin `access.create` y validar `filterOptions` antes de añadir la referencia. La comprobación ocurre después del create; si el documento no cumple el filtro, no se referencia, pero el upload creado permanece.
- [x] Capturar campos escalares requeridos editables de la colección destino y enviarlos en `_payload` al create normal; `json` se edita como JSON y los campos requeridos dentro de grupos/layouts se aplanan.
- [x] Bloquear la subida rápida cuando queda un campo requerido `array`, `blocks`, `group`, `relationship` o `upload`: sin control (tampoco textarea JSON), con aviso por campo que dirige a crear el documento desde su colección.

## Fase 4 — Verificación

- [x] Script de assertions `validateConfig` para target no existente/no-upload, serialización cliente y tipos SQL Postgres (`TEXT`, `TEXT[]`, `JSONB`).
- [x] Script runtime para casting/validación/populate (incluye denegación de read en populate).
- [x] Ampliar `db:migrate-hasmany-arrays` para convertir columnas `TEXT` heredadas de uploads escalares `hasMany` a `TEXT[]`; las bases existentes afectadas deben ejecutar el comando una vez.
- [x] Tests de integración Local API (`pnpm test:upload-field:local-api`) para persistencia single, polymorphic, hasMany, `filterOptions` por operación y read access del destino.
- [x] Test HTTP del endpoint de opciones (`pnpm test:upload-field:http`): `filterOptions` como `Where` y como función por operación, `createFields`, `canCreate` según `access.create`, `displayPreview` del field, `validateSelected`, búsqueda y previews con el objeto ya populado.
- [x] Test HTTP de la subida desde el picker: create del destino con `_payload`, hooks del destino, `access.create` denegado, filtro no elegible y selección automática del documento recién creado.
- [x] Checks estáticos del admin (`test/astro/ssr/upload-field-component-check.spec.ts`): ambos componentes compilan con `svelte/compiler` sin warnings y el bloqueo de campos complejos se aplica al control, al submit y al `_payload`.
- [x] Test end-to-end con archivo creado primero por Local API y referenciado después; quitar la referencia no debe borrar el upload.
