# Tasks Relationship Migrations — FlexiCMS

Checklist para implementar `spec.md`. Ver `plan.md` para el diseño y `../spec.md` para el field relationship.

- **Última actualización:** 2026-09-26
- **Estado:** propuesta, no implementada. Existe `pnpm db:migrate-hasmany-arrays` para PostgreSQL con alcance global; no existe el diagnóstico ni la acción scoped en Admin.

## Fase 1 — Conversión y servicio compartido

- [ ] Extraer una API server-side reutilizable para inspeccionar y migrar una columna relationship validada por configuración.
- [ ] Soportar la transición simple `TEXT` → multi `TEXT[]` para destino único.
- [ ] Conservar valor `NULL`, convertir ID escalar a array de un elemento y parsear literales PostgreSQL de array conservando orden/multiplicidad.
- [ ] Rechazar literales inválidos antes de descartar/reemplazar datos.
- [ ] Aplicar atomicidad/rollback y prevenir ejecuciones concurrentes; documentar límites del adapter.
- [ ] Devolver estado/tipo/filas procesadas sin incluir valores de documentos o referencias.

## Fase 2 — Diagnóstico de schema

- [ ] Consultar el tipo real de la columna PostgreSQL y compararlo con el tipo esperado de relationship.
- [ ] Resolver collection/field desde configuración; nunca aceptar nombres de SQL arbitrarios desde el cliente.
- [ ] Agrupar o cachear inspecciones con invalidación segura para evitar queries repetidas al renderizar formularios.
- [ ] Representar `needs-migration`, `already-migrated`, `unsupported` y errores de introspección de forma diferenciada.
- [ ] No mostrar diagnóstico positivo si el adapter no soporta inspección de schema.

## Fase 3 — Endpoint/Admin de desarrollo

- [ ] Añadir endpoint scoped que compruebe el entorno `DEV` también en servidor.
- [ ] Requerir sesión y autorización del Admin para diagnóstico/ejecución.
- [ ] Rechazar la operación en build/entorno de producción aunque se invoque el endpoint manualmente.
- [ ] Añadir confirmación con tipo actual/esperado y número de filas afectadas.
- [ ] Mostrar aviso inline en el field discrepante y botón de migración solo en desarrollo.
- [ ] Refrescar el documento/schema al completar; mostrar fallo sin ocultar que la migración no se aplicó.
- [ ] Añadir pruebas SSR/HTTP/browser del aviso, confirmación y rechazo de producción.

## Fase 4 — CLI y verificación

- [ ] Reutilizar el servicio desde `pnpm db:migrate-hasmany-arrays` en modo global sin cambiar su alcance CLI existente.
- [ ] Añadir modo preview/dry-run con resumen antes de modificar todas las columnas.
- [ ] Añadir pruebas unitarias de parsing (array vacío, nulos, escapes, varios IDs, valor escalar y literales malformados).
- [ ] Añadir pruebas de migración scoped: conversión exitosa, columna ya migrada, tipo no soportado, error y rollback.
- [ ] Verificar que una actualización Local API/REST del field vuelve a leer el valor como array después de migrar.
- [ ] Documentar backup y procedimiento de desarrollo frente a migración de despliegue.

## No incluido en la primera versión

- [ ] Downgrade automático de `hasMany` a single.
- [ ] Migración de relación simple/polimórfica a `JSONB`.
- [ ] Migraciones de schema para MongoDB o adapters externos sin un contrato específico.
