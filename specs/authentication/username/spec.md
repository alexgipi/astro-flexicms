# Spec Username Auto-generado — FlexiCMS

- **Referencia:** `docs/fields/default-fields.md` (Payload). FlexiCMS se desvía de Payload: `username` se añade a toda colección con `auth`, aunque el login por username no esté activo.
- **Ámbito:** Campo `username` siempre presente en colecciones con auth, derivado del email en create (con unicidad y código aleatorio en colisiones), editable en update, con backfill de usuarios existentes.
- **Última actualización:** 2026-09-17

## Desviación del contrato (docs de Payload)

Payload documenta que `username` se añade solo con `auth.loginWithUsername`. FlexiCMS lo **inyecta siempre** en colecciones con auth, derivándolo del email. El login sigue siendo por email salvo que `loginWithUsername` esté activo (spec `../spec.md`, C1/D1). Ventaja: activar `loginWithUsername` después no requiere migración.

## Requisitos

### 1. Campo inyectado

- **U1** Toda colección con `auth` recibirá `username` (text, `required: true`, `unique: true`, `index: true`) a través de `resolveAuthFields`, salvo que el desarrollador declare un campo `username` propio (override, igual que `email`). Aplicable también en runtime vía `getCollection()` y `ensureSchema()`.
- **U2** Escritura: en **create**, un `username` aportado en el body se ignora (se deriva del email); en **update**, es editable (varía propagada al CRUD general).

### 2. Derivación y unicidad

- **U3** En create, `username` se deriva del local-part del email: minúsculas, caracteres válidos `[a-z0-9._-]` (el resto se reemplaza por `.`, con limpieza de extremos), fallback `user` si queda vacío o el email está ausente.
- **U4** Unicidad: si la base está libre se usa tal cual; si no, se añade sufijo `-` + código aleatorio corto (~6 hex, `randomBytes`), reintentando un número acotado de veces. `unique index` en BD garantiza unicidad incluso ante carreras.
- **U5** Limpieza: en update, el username entrante se recorta (`trim`) antes de persistir.

### 3. Backfill y ciclo de vida

- **U6** `ensureSchema` ejecuta un backfill (una vez por proceso) que asigna un username derivado a las filas existentes con `username` NULL de colecciones con auth.
- **U7** Cambios de email en update **no** regeneran el username (identificador estable).

### 4. No-regresión

- **U8** Login (R20), registro/creación (CRUD POST) y admin panel siguen funcionando; el campo aparece en el formulario del admin (create: informativo/ignorado al grabar; update: editable).