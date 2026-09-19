# Plan Username Auto-generado — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`).

- **Última actualización:** 2026-09-17
- **Estado: 0% implementado** — `username` solo se inyecta con `loginWithUsername`.

## Estado actual (implementado)

- `src/lib/auth/fields.ts` (`resolveAuthFields`): `username` (text, required, unique, index) solo si `auth.loginWithUsername.enabled` (línea 142).
- `prepareAuthWriteData`: trimea `username` si es string; no genera nada.
- Login (`src/lib/auth/operations.ts`): por email; por username solo con `loginWithUsername`.
- `docs/fields/default-fields.md` (Payload): `username` cuando `loginWithUsername` está activo.

## Brechas frente al contrato

| # | Brecha | Requisito |
|---|--------|-----------|
| G1 | `username` no se inyecta sin `loginWithUsername` | U1 |
| G2 | Sin derivación del email ni deduplicación con código | U3, U4 |
| G3 | `username` aportado en create no se ignora | U2 |
| G4 | Sin backfill de usuarios existentes | U6 |
| G5 | Sin limpieza (`trim`) de username en update | U5 |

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