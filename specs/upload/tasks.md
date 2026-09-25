# Tasks Uploads — FlexiCMS

Checklist para implementar `spec.md`. Ver también `storage-adapters/tasks.md`, `../fields/upload/tasks.md` y `../local-api/tasks.md`.

- **Última actualización:** 2026-09-25
- **Estado:** core local, Local API, parser REST, serving proxy, URLs descriptivas/renombrado e Image Sizes implementados. Los tests HTTP cubren denegación `read` en las rutas Astro legacy/canónica y que filenames obsoletos no redirijan antes del access check usando una colección privada fixture. En create, verifican cleanup de original y variantes ante fallo de DB; en replace con variantes, verifican cleanup de objetos nuevos y conservación del documento/objetos anteriores ante fallos de `put` y `db.update`; al borrar, cubren fallo de variante con log y reintento. REST y Local API también se comparan en hooks de create/replace y en errores de `beforeChange` sin cambios ni objetos huérfanos. Siguen pendientes otros fallos parciales y errores de adapters. `pnpm test:uploads`, `pnpm test:uploads:http`, `pnpm typecheck` y `pnpm build` pasan. También siguen pendientes opciones Admin incompletas, field referencial y adapters externos.

## Fase 1 — Contrato y configuración (U1/U2)

- [x] Añadir `Collection.upload?: true | UploadConfig` y `FlexiCmsConfig.upload` para límites globales.
- [x] Validar opciones, límites finitos, MIME patterns, prefixes seguros, tamaños de imagen y referencias del adapter.
- [x] Añadir campos gestionados y resolver campos efectivos; proteger `storageKey`/metadatos derivados de entrada del usuario.
- [x] Alinear `filename` editable solo por el flujo de rename con `fields/default-fields/spec.md` y mantener los campos internos fuera del Admin/API.

## Fase 2 — Adapter local y ciclo de vida (U1/U4)

- [x] Implementar almacenamiento local seguro, resolución de directorio, generación de keys y CRUD de objeto.
- [x] Implementar normalización de filename, detección de contenido/MIME, metadata y validación antes de persistir.
- [x] Implementar create, replace y delete con orden seguro, cleanup idempotente y logging de objetos huérfanos.
- [x] Añadir tests básicos de filename/traversal, MIME, límite de archivo y lifecycle Local API create/replace/delete.
- [ ] Añadir tests de collisions, composición/backward compatibility de prefixes, retries generales y otros fallos parciales de storage/DB. Ya se cubren fallo de create en DB con cleanup de original/variantes, fallos de `put` de una variante y `db.update` durante replace, y fallo de delete de una variante con log de la clave/reintento.

## Fase 3 — Local API (U3/U4; `local-api/spec.md`)

- [x] Añadir `file` y `filePath` mutuamente excluyentes a `CreateOptions` y `UpdateOptions`.
- [x] Admitir `filePath` solo en runtimes Node; preservar el comportamiento sin archivo en update.
- [x] Rechazar archivos en colecciones sin uploads y reemplazos en update multi-doc.
- [x] Ejecutar hooks, access, required y validación con la misma operación CRUD.
- [x] Añadir pruebas core de create/update/delete, `filePath`, validación, rename sin operaciones de storage y metadatos/URL.
- [x] Verificar el orden/resultado de `beforeOperation`, `beforeValidate`, `beforeChange` y `afterChange` para create/replace con archivo tanto por REST como Local API.
- [x] Verificar que un error de `beforeChange` en reemplazo por ambas vías no modifica el documento ni crea objetos nuevos.
- [ ] Añadir pruebas de otros hooks, transacciones y más casos de fallos de DB, además de ampliar paridad Local API ↔ REST a otros escenarios.

## Fase 4 — REST multipart (U3/U5)

- [x] Parsear un `file` y `_payload` JSON en las rutas estándar de create/update.
- [x] Delegar las operaciones en Local API; conservar status/envelope REST existentes.
- [x] Aplicar límites de request, archivo, fields y MIME antes de la escritura; cancelar/limpiar en errores.
- [x] Añadir tests del parser multipart para `file` + `_payload`, duplicados y payload ausente.
- [x] Añadir tests HTTP REST contra Astro para multipart create, forma de respuesta, PATCH multipart de reemplazo, rename JSON y errores de payload inválido/ausente, archivo duplicado, archivo requerido y archivo enviado a colección sin uploads.
- [x] Verificar 403 al crear sin permisos, 413 por tamaño de campo vía HTTP y 413 al enviar un body realmente sobredimensionado a través del dispatcher HTTP Astro.
- [ ] Completar casos REST pendientes: confirmar que `filePath` dentro de `_payload` se rechaza por HTTP y ampliar paridad de hooks más allá de create/replace.

## Fase 5 — Serving protegido (U6)

- [x] Implementar las rutas legacy y descriptiva; localizar por ID y comprobar `read` antes de servir o redirigir.
- [x] Emitir `Content-Type`, longitud cuando exista, disposición segura y respuestas para objeto/documento inexistente.
- [x] Probar serving público/privado, `404`, `308` y renombrado con el handler compartido.
- [x] Probar por HTTP Astro las rutas legacy/descriptiva, contenido y MIME servidos, rename con redirect `308` e ID inexistente `404`.
- [x] Probar por HTTP a través del dispatcher Astro la denegación `read` en las rutas legacy y descriptiva; un filename obsoleto también debe devolver 403 sin `Location`.
- [ ] Añadir pruebas de errores de adapter remoto; verificar el comportamiento futuro de `disableAccessControl`/`generateURL`.

## Fase 5.1 — URLs descriptivas y renombrado (`filename-urls/spec.md`)

- [x] Generar `url` con el filename actual y conservar el endpoint legacy sin filename.
- [x] Añadir serving por ID + filename y `308` a la ruta canónica si el filename no coincide, respetando access control antes de redirigir.
- [x] Permitir renombrar `filename` por Local API, REST y Admin sin modificar `id`, `storageKey` ni los objetos físicos.
- [x] Añadir tests de URLs canónicas, mismatch/redirect, filename antiguo, permisos y rename sin operaciones de storage.

## Fase 6 — Image sizes y Admin (U7)

- [x] Integrar Sharp como dependencia opcional; generar dimensiones originales y variantes con `fit` configurable (`cover`, `contain`, `fill`, `inside`, `outside`) y error claro si se piden transformaciones sin Sharp.
- [x] Generar URL descriptiva del original y URLs servibles de variantes; resolver `adminThumbnail` por nombre o callback server-side.
- [x] UI Admin básica de archivo, preview del archivo persistido/seleccionado, rename y reemplazo.
- [x] `bulkUpload` crea un documento por archivo usando el mismo endpoint/pipeline.
- [ ] Completar opciones Admin pendientes (`hideRemoveFile` no está aplicado en el formulario).
- [ ] Integrar `fields/upload`: picker, `filterOptions`, `displayPreview`, populate y validación (seguir `../fields/upload/tasks.md` por separado).

## Fase 7 — Verificación global

- [x] Añadir `scripts/uploads-test.ts` y el comando `pnpm test:uploads` para core Local API/storage/parser, image sizes, metadata, serving y limpieza de variantes.
- [x] Añadir `scripts/uploads-http-test.ts` y `pnpm test:uploads:http` para cubrir las rutas Astro de REST/upload, permisos de escritura, límites, serving y rename.
- [ ] Ampliar fallos parciales de storage/DB, lifecycle y paridad de hooks. El test core cubre fallo de create en DB, fallos de `put` de variante/`db.update` durante replace y fallo de delete de variante con log/reintento. REST y Local API se comparan para hooks en create/replace; un fallo de `beforeChange` no altera documento ni storage. El body sobredimensionado y la denegación `read` se prueban por el dispatcher HTTP Astro.
- [ ] Verificar que documentos existentes sin file mantienen lecturas/updates regulares.
- [x] `pnpm test:uploads`, `pnpm test:uploads:http`, `pnpm typecheck` y `pnpm build` pasan.
