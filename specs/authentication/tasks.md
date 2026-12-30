# Tasks Authentication — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-30
- **Estado:** 100% implementado — autenticación REST, middleware, sesiones, emails, operaciones R20–R27, política `passwordHashing` (bcrypt default, Argon2id/scrypt opt-in con override por colección) y `admin.autoRefresh`/`admin.autoLogin` (I1–I6) implementados y verificados.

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

## Fase 9 — Hashing configurable (H1–H5)

- [x] Tipos `PasswordHashingConfig`/`PasswordHashingAlgorithm` en `packages/core/src/flexi/types.ts`; `FlexiCmsConfig.passwordHashing` global y `CollectionAuthConfig.passwordHashing` override opcional
- [x] `packages/core/src/auth/password.ts`: bcrypt default coste 12, Argon2id (`@node-rs/argon2`, default 19456 KiB / 2 / 1), scrypt (`node:crypto`, default N=32768/r=8/p=1) y formatos autodescriptivos en un único campo `password`
- [x] `resolvePasswordHashing`/`resolveCollectionPasswordHashing` con merge global → override; `verifyPassword` multi-formato y `needsPasswordRehash`
- [x] Rehash transparente al login correcto en `local-api/auth.ts` (también migra bcrypt coste 10) y hash con política efectiva en create/update/reset (`prepareAuthWriteData`, `localResetPassword`)
- [x] Validación de `passwordHashing` global y por colección en `packages/core/src/flexi/config-helpers.ts`
- [x] Evidencia: `test/core/unit/password-hashing.unit.spec.ts` (18/18), `pnpm --filter @flexicms/core typecheck`, `pnpm --filter flexicms-test-suite exec vitest run core/unit/password-hashing.unit.spec.ts`; docs `docs-flexicms/authentication/password-hashing.md`

## Fase 10 — Auto-login y auto-refresh (I1–I6)

- [x] Tipos `AdminAutoLoginConfig` + `AdminConfig.autoRefresh`/`autoLogin` en `packages/core/src/flexi/types.ts` y export en `@flexicms/core/flexi`; export `./auth/admin-auto` en `packages/core/package.json`
- [x] Validación de `admin.autoRefresh` y `admin.autoLogin` en `packages/core/src/flexi/config-helpers.ts` (I5)
- [x] Helpers `getAdminAutoLoginConfig`/`isAdminAutoLoginPrefillOnly`/`shouldWarnAdminAutoLoginInProduction`/`warnAdminAutoLoginInProduction` en `packages/core/src/auth/admin-auto.ts` (I6)
- [x] `extendSession` devuelve `false` si falta la sesión o no coincide el usuario; `refreshOperation` responde 401 sin token/cookie si no puede extenderla (I3)
- [x] `RequestUserResolution.exp`, `locals.exp` en `packages/astro/src/types.d.ts` y middleware (I3)
- [x] `packages/astro/src/lib/admin-auto-refresh.ts` (margen/delay/exp/backoff) + `packages/astro/src/components/admin/AutoRefresh.svelte` (fetch same-origin, `visibilitychange`, reintentos, 401/403 → login, sin `location.reload()`) (I1–I2)
- [x] `AdminLayout.astro` monta `AutoRefresh` solo con sesión `local-jwt` y `admin.autoRefresh` (I1)
- [x] `packages/astro/src/lib/admin-auto-login.ts` + middleware: modo completo en `/admin/*` (exclusiones, destino seguro, cookie, 302) y aviso de producción (I4–I6)
- [x] `login.astro` + `LoginForm.svelte`: prefill en `prefillOnly: true`, soporte username, `auth.username` en 4 idiomas; modo completo no envía credenciales al cliente (I4)
- [x] Tests: `test/core/unit/admin-auth-options.unit.spec.ts` (7/7) y `test/astro/ssr/admin-auto-auth.spec.ts` (12/12)
- [x] Docs `docs-flexicms/authentication/auto-login-auto-refresh.md` + índice `docs-flexicms/README.md` (ejemplo `process.env.NODE_ENV`, aviso de producción, refresco sin recarga)
- [x] `specs/admin-panel/auth/` referencia a esta spec sin duplicar R11/R12; `specs/README.md` actualizado

## Notas de verificación

- `pnpm add bcryptjs jose`
- Flujo completo contra postgres: create user → verify → login → me → refresh → logout; unlock; forgot → reset.
- `GET /api/users/me` sin credenciales → `{ user: null }`.
- `password`/`apiKey` ausentes de toda respuesta.
- Colisión de rutas `verify/[token]` vs `[id]`: comprobar `POST /api/users/verify/TOKEN`.
- No romper R1–R16 ni globals (R28/R29).