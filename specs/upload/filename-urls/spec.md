# Spec — URLs descriptivas de Uploads

- **Ámbito:** URLs de serving de archivos upload y renombrado del campo `filename`.
- **Última actualización:** 2026-09-25
- **Estado:** implementada; validada con `pnpm test:uploads`, `pnpm typecheck` y `pnpm build`.
- **Relacionado:** `../spec.md` (precisa U2 y U6).

## Objetivo y límites

Incluir el `filename` actual en las URLs de serving de archivos, manteniendo el ID del documento Media como identidad estable del recurso y `storageKey` como identidad interna del objeto físico. Cambiar `filename` no renombra, mueve ni vuelve a guardar el objeto en storage.

Esta spec no cambia UUID existentes, el contrato de los storage adapters ni el access control de uploads. La redirección por un filename antiguo o incorrecto canonicaliza la URL del mismo documento; no introduce un sistema general de redirecciones.

## Modelo de identidad

- **FU1.1** `id` es la identidad estable del documento Media y el único identificador usado para localizar el documento en las rutas descritas aquí.
- **FU1.2** `storageKey` es la identidad interna del objeto físico en storage. No deriva de `filename` y no se expone en respuestas públicas.
- **FU1.3** `filename` es el nombre actual y editable del archivo. Al crear un documento con archivo se inicializa con el nombre normalizado recibido; puede cambiar posteriormente.
- **FU1.4** Los demás metadatos (`mimeType`, `filesize`, `width`, `height`, `alt`, `caption`, etc.) conservan el contrato actual.

## Renombrado

- **FU2.1** Local API y REST permiten renombrar un Media existente mediante `update` con `data.filename`, respetando access control, hooks y validación comunes.
- **FU2.2** El Admin permite editar `filename` sin volver a subir el archivo.
- **FU2.3** El nuevo valor se valida y normaliza con las reglas seguras de filename existentes. No se aceptan nombres vacíos ni traversal; el valor no se interpreta como ruta física.
- **FU2.4** `filename` es la única excepción editable entre los campos administrados de upload. `storageKey`, `storageAdapter` y el resto de metadatos derivados siguen protegidos frente a escrituras arbitrarias.
- **FU2.5** Renombrar solo actualiza `filename`. No cambia `id` ni `storageKey` y no llama a `put`, `get`, `delete` ni mueve el objeto físico.
- **FU2.6** Al crear o reemplazar el archivo, `filename` se inicializa desde el nombre normalizado del archivo recibido. En una operación que incluye un archivo nuevo se rechaza un `data.filename` explícito, evitando dos fuentes de nombre en la misma operación.

## URLs y resolución

- **FU3.1** La URL descriptiva canónica es `/api/{collection}/{id}/file/{filename}`. El filename se codifica como un único segmento de ruta.
- **FU3.2** Las respuestas de API incluyen en `url` la URL descriptiva con el filename actual. Se conserva el comportamiento existente de `serverURL` al construir la URL.
- **FU3.3** `GET /api/{collection}/{id}/file` se mantiene como endpoint compatible sin filename y sirve el archivo con `200`; no redirige a la ruta descriptiva.
- **FU3.4** En la ruta con filename, FlexiCMS busca el documento exclusivamente por `id`, obtiene su `storageKey` y accede al objeto mediante el adapter configurado. El filename de la ruta nunca se utiliza para buscar el documento ni el objeto.
- **FU3.5** El handler comprueba el access control `read` antes de servir el archivo o emitir una redirección. Una respuesta no debe revelar el filename actual a quien no tenga permiso de lectura.
- **FU3.6** Si el filename de la ruta coincide con el filename actual, el endpoint sirve el archivo con `200`.
- **FU3.7** Si el ID corresponde a un documento Media con archivo y el filename está obsoleto o es incorrecto, el endpoint responde `308 Permanent Redirect` con `Location` apuntando a la URL canónica actual del mismo ID.
- **FU3.8** La redirección se construye exclusivamente con el slug, ID y filename del documento resuelto; no se aceptan destinos de redirect proporcionados por el cliente.
- **FU3.9** Un ID inexistente, o un documento existente sin objeto asociado, responde `404`. Los errores de access control conservan el contrato HTTP/API existente.
- **FU3.10** Un filename antiguo no requiere historial: el ID permite resolver el documento y generar la URL canónica actual.

## Respuesta pública y compatibilidad

- **FU4.1** La API puede exponer `id`, `filename` y `url`, pero no expone `storageKey` ni `storageAdapter` por esta funcionalidad.
- **FU4.2** El endpoint sin filename sigue sirviendo el archivo para mantener compatibilidad con URLs existentes.
- **FU4.3** Incluir el filename ofrece una URL descriptiva, pero no garantiza una mejora de ranking. La URL no cambia el carácter público o privado del archivo ni omite su access control.
- **FU4.4** Esta spec define las URLs generadas por el endpoint de FlexiCMS. No cambia URLs directas que un storage adapter genere bajo su propio contrato.

Ejemplo de respuesta tras renombrar:

```json
{
  "id": "fab64cda-e52c-4539-8771-92104a08b80c",
  "filename": "dashboard-cooursel.png",
  "url": "/api/media/fab64cda-e52c-4539-8771-92104a08b80c/file/dashboard-cooursel.png"
}
```

## Criterios de aceptación

- [x] La subida crea Media con sus metadatos y un `storageKey` independiente de `filename`.
- [x] `GET /api/{collection}/{id}/file` sirve el archivo con `200`.
- [x] `GET /api/{collection}/{id}/file/{currentFilename}` sirve el archivo con `200`.
- [x] Un filename incorrecto o antiguo para un ID válido responde `308` hacia el filename actual.
- [x] Un ID inexistente responde `404`.
- [x] Un usuario sin permiso no recibe el filename canónico mediante una redirección.
- [x] Renombrar mediante Local API, REST o Admin actualiza `filename`, pero conserva `id` y `storageKey`.
- [x] Renombrar no crea, mueve, reemplaza ni elimina objetos físicos.
- [x] La respuesta de API incluye siempre la URL descriptiva con el filename actual y no expone `storageKey`.
- [x] Los tests cubren upload, serving por ambas rutas, mismatch/308, ID inexistente, permisos, renombrado y ausencia de operaciones físicas durante rename.
