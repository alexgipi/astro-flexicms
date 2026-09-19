# Tasks Username Auto-generado — FlexiCMS

Checklist de implementación contra la spec (`spec.md`).

| # | Tarea | Estado |
|---|-------|--------|
| T1 | `resolveAuthFields` inyecta `username` en colecciones con auth (sin `loginWithUsername`) — `src/lib/auth/fields.ts` | [x] |
| T2 | `prepareAuthWriteData`: en create eliminar el `username` aportado; el `trim` de update queda | [x] |
| T3 | `src/lib/auth/usernames.ts`: `usernameBaseFromEmail` (sanitización + fallback `user`) | [x] |
| T4 | `src/lib/auth/usernames.ts`: `generateUsername` (base + código aleatorio, reintentos acotados) | [x] |
| T5 | `src/lib/auth/usernames.ts`: `backfillUsernames` (filas con `username` NULL) | [x] |
| T6 | `src/pages/api/[col].ts` POST: generar username cuando venga vacío | [x] |
| T7 | `src/lib/collections.ts` `ensureSchema`: backfill una vez por proceso en colecciones con auth | [x] |
| T8 | Verificación: `tsc --noEmit` y `astro build` limpios | [x] |
| T9 | Verificación runtime: `maria@x.com`/`maria@y.com` → `maria` y `maria-<código>` | [x] |
| T10 | Verificación runtime: backfill de usuario existente (`alex`), `PATCH` username, login por email intacto | [x] |

## Notas

- **Bug de `{#if}`**: no aplica (sin plantillas `.astro` nuevas en esta tarea).
- Dev server en background para la verificación: `curl.exe` contra `http://localhost:4321`.