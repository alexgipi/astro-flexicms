# Tasks Relationship Field — FlexiCMS

Checklist contrastado con la implementación actual. El contrato está en `spec.md`.

- **Última actualización:** 2026-12-29
- **Estado:** ✅ Picker Admin actualizado a tags con dropdown, creación/edición en pestaña nueva y drag-and-drop; `relationTo` tipado con `CollectionSlug` (2026-12-29); pendientes cobertura HTTP/UI completa, round-trip PostgreSQL/MongoDB y migración simple→polimórfica.

## Fase 1 — Tipo y configuración

- [x] Usar `relationship` como discriminante vigente en tipos, configuración, casting, adapters, populate y Admin.
- [x] Requerir `relationTo` y validar uno o varios slugs contra las colecciones configuradas.
- [x] Tipar `relationTo` como `CollectionSlug | CollectionSlug[]` con `GeneratedTypes` aumentado (error compile-time en slug inexistente; `test/typescript/typed-local-api.check.ts`).
- [x] Tipar/validar `hasMany`, `maxDepth`, `filterOptions`, `sortOptions` y `admin.isSortable`.
- [x] Definir las formas de valor simple y polimórfica en los tipos/casting.

## Fase 2 — Casting, validación y persistencia

- [x] Persistir referencias simples single/multi como `TEXT`/`TEXT[]` en PostgreSQL y string/array en MongoDB.
- [x] Persistir referencias polimórficas single/multi como `JSONB` en PostgreSQL y objeto/array en MongoDB.
- [x] Rechazar forma/cardinalidad incorrecta y destinos/IDs inválidos en create/update.
- [x] Validar relaciones en grupos, arrays, bloques y otros paths anidados soportados por `flattenFieldPaths`.
- [x] Aplicar `filterOptions` también al guardar referencias (create, update y updateMany).
- [x] Comprobar existencia de referencias contra el adapter.
- [x] Extender `db:migrate-hasmany-arrays` para migrar columnas `TEXT` legacy de relationships simples `hasMany` a `TEXT[]`, incluyendo literales PostgreSQL almacenados y valores single antiguos.
- [ ] Añadir prueba de round-trip con adapters PostgreSQL y MongoDB reales; los tests actuales verifican mapeo PostgreSQL/runtime con adapter simulado y el parser de migración.
- [ ] Diseñar y probar migración de columna al convertir una relación simple existente a polimórfica (`TEXT`/`TEXT[]` → `JSONB`).

## Fase 3 — Populate y permisos

- [x] Poblar relaciones simples y polimórficas con `depth`, `maxDepth` y selección del documento destino.
- [x] Respetar `access.read` del destino cuando la operación usa `overrideAccess: false`.
- [x] Omitir el documento denegado/inexistente sin exponerlo en la respuesta populada.
- [x] Añadir cobertura runtime de populate simple/polimórfico con read access permitido y denegado.
- [ ] Ampliar integración para validar permisos a través de las operaciones REST/Local API y profundidad anidada.

## Fase 4 — Admin

- [x] Reemplazar el input manual de IDs por `RelationshipField.svelte`.
- [x] Añadir endpoint `POST /api/admin/relationship-field/options` con búsqueda y límites de resultados.
- [x] Aplicar access `read` usando Local API con `overrideAccess: false` a opciones y referencias seleccionadas.
- [x] Aplicar `filterOptions` y `sortOptions` server-side a candidatos.
- [x] Mostrar títulos (`useAsTitle` si está configurado) incluso para objetos que ya llegan populados, sin esperar a abrir el picker; fallback al ID.
- [x] En edición, hidratar los títulos de relaciones ID-only al montar vía `selectedDocs`, sin mutar los IDs del draft y respetando access/filtros.
- [x] Implementar selección single/multi y destino para fields polimórficos.
- [x] Mostrar selecciones como tags con edición en pestaña nueva y acción de quitar.
- [x] Reordenar tags con drag-and-drop y alternativa de teclado; respetar `admin.isSortable: false` sin mostrar flechas.
- [x] Sustituir el modal por dropdown con caret; ocultar de las opciones los documentos ya seleccionados.
- [x] Añadir botón `+` que abre la ruta de creación de la colección activa en una pestaña nueva.
- [x] Serializar valores seleccionados en forma simple o `{ relationTo, value }`.
- [x] Resolver el owner del picker como collection o global y añadir regresión HTTP con relación en `site_settings`.
- [ ] Añadir pruebas HTTP del endpoint: búsqueda, sorting, filtros estáticos/callback y denegación de acceso.
- [ ] Añadir pruebas de interacción del componente para single/multi, cambio de destino polimórfico y reordenamiento.

## Fase 5 — Verificación

- [x] Crear `test/fields/relationship-runtime-test.int.spec.ts` con comprobaciones de configuración, formas de payload, filtro, referencias inválidas/anidadas, tipo PostgreSQL y populate/access.
- [x] Verificar typecheck y build del proyecto.
- [x] Incorporar el runtime test como `pnpm test:relationship`.
- [x] Cubrir por HTTP la carga de opciones y la hidratación de una selección para un relationship perteneciente a un global (`test/rest-api/endpoints-test.int.spec.ts`).
- [x] Añadir check SSR estático del flujo de hidratación ID-only (`test/astro/ssr/relationship-field-hydration-check.spec.ts`).
- [x] Ampliar el check del componente para dropdown, filtrado de seleccionados, reorder draggable y enlaces de editar/crear.
- [ ] Añadir cobertura de integración del endpoint/picker y de ambos adapters de base de datos.
