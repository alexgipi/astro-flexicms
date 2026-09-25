# Plan Uploads — FlexiCMS

Análisis de la implementación actual y enfoque para implementar `spec.md`.

- **Última actualización:** 2026-09-25
- **Estado:** implementación parcial verificada. Configuración básica, storage local, Local API, parser REST multipart, serving protegido, URLs descriptivas/renombrado, Image Sizes con Sharp opcional y `adminThumbnail` están implementados. Hay cobertura HTTP inicial de las rutas Astro; un body realmente sobredimensionado y la denegación `read` se prueban por el dispatcher HTTP, incluyendo filename obsoleto sin redirect. Los tests core cubren además fallo de `put` de una variante y fallo de `db.update` durante replace, verificando cleanup de objetos nuevos y conservación del estado previo; al borrar, se prueba el fallo de una variante, el log de su storage key y el reintento. Los tests HTTP comparan hooks de create/replace por REST y Local API y aseguran que un error de `beforeChange` no altera documento ni storage. Pendientes principales: otros fallos parciales DB/storage/adapters, más paridad de hooks, opciones Admin, picker/populate del field y adapters externos. `pnpm test:uploads`, `pnpm test:uploads:http`, `pnpm typecheck` y `pnpm build` pasan según `tasks.md`.

## Estado actual

- `type: 'upload'` sigue siendo un placeholder para el field referencial, pero el sistema de colección `upload: true | UploadConfig` y sus metadatos ya están implementados.
- `FlexiCms.create`/`update` aceptan `file` y `filePath`; el almacenamiento local y la limpieza del ciclo de vida están integrados con la Local API.
- REST admite multipart `file` + `_payload` en las rutas estándar y delega create/update en la Local API. `scripts/uploads-http-test.ts` verifica por HTTP create, reemplazo, rename, forma de respuesta, errores de parser y límites; quedan casos de paridad y fallos parciales.
- El serving protegido conserva `GET /api/{collection}/{id}/file` y añade la ruta descriptiva por ID + filename, canonicalizada con `308`; el test HTTP verifica ambas rutas, redirect, 404 y denegación `read` por dispatcher con una colección privada fixture, incluyendo que filename obsoleto no revele `Location`. Faltan casos de error de adapters.
- El tipo público `UploadStorageAdapter` ya existe en `src/lib/flexi/types.ts`. El adapter local está en core; no existen paquetes `@flexicms/storage-*` en `packages/`.

## Brechas

| # | Brecha | Requisitos | Impacto |
| --- | --- | --- | --- |
| G2 | Cobertura de integración REST/access y fallos parciales incompleta | U3–U6 | `pnpm test:uploads:http` cubre rutas Astro, multipart, permisos de escritura, serving público, un body sobredimensionado real y read denegado a través del dispatcher; la prueba usa una colección privada fixture para comprobar los handlers legacy/canónico y filename obsoleto. `pnpm test:uploads` cubre fallos de `put` de variante y `db.update` en replace con cleanup y conservación del estado anterior. Faltan otros fallos DB/storage/adapters y paridad de hooks en más escenarios |
| G3 | El field referencial `type: 'upload'` no tiene picker/populate | field spec | Los documentos aún no pueden seleccionar referencias desde Admin |
| G4 | Los adapters externos no están implementados; `generateURL` solo existe en el tipo y no se consume en runtime | storage-adapters spec | Solo está disponible el storage local del core |
| G5 | Algunas opciones Admin no se aplican, incluido `hideRemoveFile` | U1/U7 | La opción se valida y se pasa como metadata, pero el formulario no la usa |

## Enfoque por capas

1. **Implementado — Contrato y tipos:** `UploadConfig`, límites globales, `UploadFileInput` y `UploadStorageAdapter` están definidos/exportados; la config upload valida opciones y campos gestionados.
2. **Implementado — Storage y lifecycle:** storage local, keys independientes del filename, normalización y operaciones de objeto están integrados. Las variantes se persisten por objeto. Se prueban fallos de `put` de variante y `db.update` durante replace, con cleanup de objetos nuevos y conservación del estado previo; al borrar, el test verifica que un fallo de variante se registra con la clave y admite reintento. Faltan casos de collisions, retries generales y otros fallos.
3. **Implementado — Local API:** `file`/`filePath`, validación, hooks/access y ciclo de vida básico de create/update/delete están integrados. Se prueba la paridad de hooks para create/replace de uploads y que un error en `beforeChange` no almacena el nuevo archivo; faltan otros hooks, transacciones y fallos parciales.
4. **Implementado parcialmente — REST multipart:** parsea `file` + `_payload`, limita el body antes de `Request.formData()` y delega en Local API. Un body que supera realmente el límite ya se prueba por el dispatcher HTTP; también se compara la paridad de hooks para create/replace con Local API y el fallo de `beforeChange`. Sigue materializando los bytes en memoria; faltan tests de paridad HTTP en otros escenarios.
5. **Implementado — Serving/access:** rutas legacy, descriptiva y de variantes, búsqueda por ID, access `read` y redirect `308` hacia el filename actual. Los tests HTTP prueban serving legacy/descriptivo y read denegado por dispatcher sin redirect ante filename obsoleto; faltan pruebas HTTP de variantes y errores de adapters.
6. **Pendiente — Adapters externos:** crear paquetes conforme a `storage-adapters/spec.md`; el tipo del contrato y el adapter local ya existen.
7. **Implementado parcialmente — Admin y field:** UI básica, preview, reemplazo, rename y bulk upload existen. Faltan opciones como `hideRemoveFile` y el picker/populate del field `upload`.
8. **Parcial — Verificación ampliada:** hay tests core y pruebas HTTP contra Astro para las rutas de upload/serving. Un body real que supera el límite y read access denegado, incluido un filename obsoleto sin revelar `Location`, se prueban a través del dispatcher HTTP. Los fallos de `put` de variante y `db.update` durante replace ya se cubren en core. Completar otros fallos DB/storage/adapters y paridad de hooks.

## Orden sugerido

1. Completar cobertura REST HTTP, access control y fallos parciales de DB/storage (G2).
2. Completar las opciones Admin pendientes (G5).
3. Implementar picker/populate del field referencial según `../fields/upload/` (G3).
4. Implementar adapters externos y decidir/implementar el uso runtime de `generateURL` según `storage-adapters/plan.md` (G4).

## Riesgos

- **Memoria/request buffering:** el parser limita el body antes de llamar `Request.formData()`, pero materializa el body limitado y el archivo como `Uint8Array`; no es streaming y puede consumir memoria hasta el límite configurado.
- **Atomicidad DB/object store:** no hay transacción distribuida; usar orden seguro, limpieza idempotente y registrar objetos huérfanos.
- **Access control:** no devolver URL pública por defecto; siempre revisar `read` al servir por proxy.
- **Node vs runtimes edge:** `filePath` es solo para entornos Node. El contrato de adapter debe permitir fuentes byte/stream para adapters edge.
- **Compatibilidad del field:** `relationTo` polimórfico/`hasMany` modifica formas persistidas y debe quedar alineado con common y relationship.

## Verificación

Ya ejecutados y registrados como passing en `tasks.md`: `pnpm test:uploads`, `pnpm test:uploads:http`, `pnpm typecheck` y `pnpm build`.

Pendiente para completar la spec:

- Completados parcialmente: tests REST HTTP de create/reemplazo multipart, errores del parser, límites de campo, respuestas y serving; hooks de create/replace se comparan con Local API. Ampliar la paridad a otros escenarios.
- El body sobredimensionado y el read access denegado ya se prueban a través del dispatcher HTTP Astro. La denegación usa la colección fixture `uploads-http-private-media` y comprueba que un filename obsoleto no revela `Location`.
- Los tests core verifican fallo de create en DB con cleanup, fallos de `put` de variante/`db.update` durante replace con conservación del estado previo y fallo de borrado de variante con clave registrada/reintento. El test HTTP compara hooks de create/replace por REST y Local API y confirma que un `beforeChange` fallido no cambia documento ni storage. Siguen pendientes otros errores de DB/storage/adapters.
- Tests de opciones Admin y field referencial. Image Sizes y `adminThumbnail` tienen cobertura core en `pnpm test:uploads`.
- Typecheck/tests por paquete cuando se implementen adapters externos.
