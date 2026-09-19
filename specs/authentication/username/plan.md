# Plan Username Auto-generado — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`).

- **Última actualización:** 2026-09-19
- **Estado: implementado y verificado** — `username` se genera, se deduplica y se hace backfill en colecciones con auth.

## Estado actual (implementado)

- `resolveAuthFields` inyecta `username` en colecciones con auth, conservando overrides declarados.
- En create se ignora el username aportado y se genera uno a partir del email.
- La generación incluye sanitización, deduplicación y reintentos acotados.
- `ensureSchema` hace backfill de usuarios existentes una vez por proceso.
- En update se conserva el valor aportado y se aplica `trim`.
- Login por email y, cuando está configurado, por username siguen funcionando.

## Estado frente al contrato

Las brechas G1–G5 están resueltas. La implementación está verificada con typecheck, build y pruebas runtime de generación, colisión, backfill, update y login.

## Enfoque de implementación

1. **Campo (G1)** — `resolveAuthFields` en `src/lib/auth/fields.ts`: quitar la condición `loginWithUsername.enabled`; inyectar `username` en toda colección con auth salvo override declarado. En `prepareAuthWriteData`, rama `create`: eliminar el `username` del body (se deriva luego); rama `update`: conservarlo.
2. **Generación (G2, G3)** — nuevo `src/lib/auth/usernames.ts`: `usernameBaseFromEmail(email)`, `generateUsername(db, collection, email)`, `backfillUsernames(db, collection)`. Sin imports de `collections` (evitar ciclos): recibe `DatabaseAdapter` como parámetro.
3. **Punto de creación (G2)** — `src/pages/api/[col].ts` (POST): tras `prepareAuthWriteData`, si es colección con auth y `username` vacío → `generateUsername` y guardarlo antes de `db.create`.
4. **Backfill (G4)** — `src/lib/collections.ts` (`ensureSchema`): tras `syncColumns`/`ensureIndexes`, `backfillUsernames` protegido por un flag en memoria (una vez por proceso); añade columna vía sync de schema y puebla las filas NULL.
5. **Sin cambios (G5)** — el `trim` de update ya existe en `prepareAuthWriteData`.

## Riesgos

- **Importación circular**: `usernames.ts` no debe importar `collections.ts` (que sí importa `auth/fields`). Se pasa `db` como argumento.
- **Carreras de creación**: la unicidad la garantiza el `unique index`; si dos creates coinciden, el perdedor recibe el error actual de la BD.
- **Scale del backfill**: consulta completa de la tabla; aceptable para esta fase (flag de una sola ejecución por proceso).

## Notas de verificación

- Crear `maria@x.com` y `maria@y.com` → `maria` y `maria-<código>`.
- User existente (`alex`) → backfill `alex` (o `alex-<código>` si colisiona).
- `PATCH` con `username` cambia el valor; login de email intacto; admin muestra/edita el campo.
- `tsc --noEmit`, `astro build` limpios.