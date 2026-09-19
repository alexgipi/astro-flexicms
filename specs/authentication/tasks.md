# Tasks Authentication — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-09-17
- **Estado: 100% implementado**

## Fase 1 — Config y tipos (A1–A5)

- [x] `CollectionAuthConfig` en `src/lib/flexi/types.ts` (`tokenExpiration`, `verify`, `maxLoginAttempts`, `lockTime`, `cookies`, `depth`, `disableLocalStrategy`, `loginWithUsername`, `removeTokenFromResponses`, `strategies`, `useAPIKey`, `useSessions`, `forgotPassword`)
- [x] `Collection.auth` (`true` | `CollectionAuthConfig`)
- [x] `CollectionField.saveToJWT`: `boolean | string`
- [x] Base config: `secret`, `serverURL`, `csrf[]`, `cors[]`, `email` en `FlexiCmsConfig`
- [x] Validación en `src/lib/flexi/config-helpers.ts` (A4): `secret` requerido con auth; `loginWithUsername` requiere campo `username`; `verify` requiere `email`
- [x] `resolveAuthFields` en `src/lib/auth/fields.ts` — inyecta campos B1–B5 en `collection.fields` a nivel runtime (conservando `collection.fields` declarado intacto)
- [x] Adaptar `knownColumns`/`castValue`/`emptyValue` para los campos inyectados sin romper R9–R16

## Fase 2 — Credenciales (B1–B7, C1)

- [x] `src/lib/auth/password.ts`: `hashPassword`/`verifyPassword` con `bcryptjs`
- [x] Gestión de `loginAttempts`/`lockUntil` (incremento, lock al superar `maxLoginAttempts` durante `lockTime`, reset al logear)
- [x] Hash automático del `password` en create/update de usuarios
- [x] Ocultar `password`, `apiKey`, `apiKeyIndex`, `_verificationToken`, `loginAttempts`, `lockUntil` de todas las respuestas de la API (incl. `select[password]=true`)
- [x] `enableAPIKey`/`apiKey`/`apiKeyIndex` (B5)

## Fase 3 — Tokens (C2, E1–E2)

- [x] `src/lib/auth/jwt.ts` con `jose`: procesado del secret (SHA-256 → hex → 32 chars)
- [x] `signToken(collection, user, { saveToJWT }, tokenExpiration)`
- [x] `verifyToken` y resolución del `user` bindeado (poblado con `auth.depth`)
- [x] Recolección de token data `saveToJWT` (`src/lib/auth/token-data.ts`), incl. aliases y campos en grupos

## Fase 4 — Request, cookies y API keys (C3–C7)

- [x] `src/lib/auth/cookies.ts`: set/get/clear cookie `flexicms-token` (secure/sameSite/domain)
- [x] `src/lib/auth/api-keys.ts`: hash + índice + comparación; cabecera `<slug> API-Key <key>`
- [x] `src/middleware.ts`: resuelve `locals.user`/`locals.strategy` (cookie, JWT o API key) solo en rutas de colecciones con auth; sin afectar rutas actuales
- [x] Estrategias custom (`auth.strategies`): ejecutar `authenticate` en orden tras las built-in; bind `locals.user` + `_strategy:<name>`; aplicar `responseHeaders` desde el middleware mutando el `Response` de `next()`
- [x] CSRF: `csrf[]` + Origin check para autenticación por cookie
- [x] `_strategy` en respuestas (`local-jwt`, `api-key`)

## Fase 5 — Operaciones REST (D1–D9 = R20–R27)

- [x] POST `/api/{col}/login` (R20) — `{ message: 'Auth Passed', user, token, exp }`; 401/403/423; setea cookie
- [x] POST `/api/{col}/logout` (R21) — `{ message }`; borra cookie y sesión (`?allSessions`)
- [x] POST `/api/{col}/unlock` (R22) — `{ message: 'Success' }`
- [x] POST `/api/{col}/refresh-token` (R23) — `{ message, refreshedToken, exp, user }`; requiere token no expirado
- [x] POST `/api/{col}/verify/[token]` (R24) — `{ message: 'Email verified successfully.' }`
- [x] GET `/api/{col}/me` (R25) — `{ user, collection, token, exp }` o `{ user: null }`
- [x] POST `/api/{col}/forgot-password` (R26) — `{ message: 'Success' }`
- [x] POST `/api/{col}/reset-password` (R27) — `{ message, token, user }`; auto-login y revocación de sesiones
- [x] 404 en todas estas rutas para colecciones sin `auth` (D9)

### Archivos implicados

- `src/pages/api/[col]/login.ts`, `logout.ts`, `unlock.ts`, `refresh-token.ts`, `me.ts`, `forgot-password.ts`, `reset-password.ts`, `verify/[token].ts`

## Fase 6 — Sesiones (G1–G3)

- [x] `src/lib/auth/sessions.ts` + tabla interna `flexicms_sessions` creada en `ensureSchema` (`src/lib/collections.ts`)
- [x] Claim `sid` en el JWT y validación por sesión con `useSessions` (modo stateless con `useSessions: false`)
- [x] `logout` `allSessions`; `refresh-token` rota/extiende la sesión

## Fase 7 — Emails (F1–F4)

- [x] Contrato `email` adapter plugable en config (default: log a consola; ver `specs/email/`)
- [x] `verify.generateEmailHTML`/`generateEmailSubject` y envío en creación de usuario con `verify`, a través de `config.email`
- [x] `forgotPassword.expiration` + `generateEmailHTML`/`generateEmailSubject` y envío en `forgot-password`
- [x] URLs basadas en `serverURL` (o inferidas del `req`)

## Fase 8 — Integración con rest-api

- [x] Marcar R20–R27 como implementadas en `specs/rest-api/tasks.md` (Fase 3)
- [x] Actualizar la brecha G3 de `specs/rest-api/plan.md` apuntando a `specs/authentication`

## Notas de verificación

- `pnpm add bcryptjs jose`
- Flujo completo contra postgres: create user → verify → login → me → refresh → logout; unlock; forgot → reset.
- `GET /api/users/me` sin credenciales → `{ user: null }`.
- `password`/`apiKey` ausentes de toda respuesta.
- Colisión de rutas `verify/[token]` vs `[id]`: comprobar `POST /api/users/verify/TOKEN`.
- No romper R1–R16 ni globals (R28/R29).