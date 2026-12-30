# Tasks Refresh Tokens — FlexiCMS

Checklist de ejecución. Ver `plan.md` para el enfoque y `spec.md` para el contrato.

- **Última actualización:** 2026-12-30
- **Estado:** implementado y verificado — Fases 1–8 completadas (2026-12-30).

## Fase 0 — Documentación de la spec

- [x] `specs/authentication/refresh-tokens/spec.md`
- [x] `specs/authentication/refresh-tokens/plan.md`
- [x] `specs/authentication/refresh-tokens/tasks.md`
- [x] `specs/authentication/spec.md`: retirar la decisión "Refresh token OAuth-style fuera de alcance" y enlazar la sub-spec (B6/D1/D4/G1–G3 extendidos)
- [x] `specs/README.md`: fila `authentication/refresh-tokens` y contador de specs
- [x] Sincronizar `docs/authentication/overview.md` y `docs/authentication/operations.md` con los cambios de refresh tokens de Payload main (referencia; RT29)

## Fase 1 — Configuración (RT1–RT4)

- [x] `packages/core/src/flexi/types.ts`: `RefreshTokensAuthConfig`, `CollectionAuthConfig.refreshTokens` y tipo normalizado `{ expiration: number } | false`
- [x] `packages/core/src/auth/fields.ts` (`normalizeAuth`): default `false`, `true` ⇒ `{ expiration: 2592000 }`, objeto sin expiration ⇒ default; `getRefreshTokenExpiration` (config o default 30 días)
- [x] `packages/core/src/flexi/config-helpers.ts`: validar boolean/objeto, `expiration` entero positivo, `refreshTokens` requiere `useSessions !== false`; scopes `auth.refreshTokens*` / `<slug>.auth.refreshTokens*`
- [x] Tests unitarios de validación/normalización (incl. `refreshTokens: true`, `{ expiration }`, valores inválidos, `useSessions: false`)

## Fase 2 — Sesiones (RT5, RT9, RT33)

- [x] `packages/core/src/auth/sessions.ts`: `refreshCount` (number) y `refreshedAt` (date) en `sessionTableFields` y `SessionRecord`
- [x] `ensureSessionsTable`: llamar `ensureColumns` para añadir columnas a tablas existentes sin perder filas (idempotente)
- [x] Helper de actualización de rotación (`refreshCount`, `refreshedAt`, `expiration` en una escritura; valor absoluto)
- [x] Tests: tabla antigua sin columnas se actualiza y sus sesiones siguen valiendo (count nulo = 0); `createSession`/`extendSession`/borrado sin regresión

## Fase 3 — Núcleo de refresh tokens (RT6–RT10, RT18–RT19)

- [x] Nuevo `packages/core/src/auth/refresh-tokens.ts`: cifrado AES-256-GCM con clave derivada de `config.secret` (dominio `flexicms-refresh-token`), prefijo `v1:`, IV aleatorio, JSON `{ collection, sid, userID, refreshCount }`
- [x] `decryptRefreshToken` tolerante a fallos (prefijo, autenticación, JSON) ⇒ inválido sin lanzar; solo secret actual
- [x] `createRefreshToken({ collection, session, userID, config })`
- [x] `redeemRefreshToken` con validación completa (colección, sesión existente/no expirada/del usuario, usuario existente/no trash/`_verified` si `verify`), rotación `n→n+1`, gracia 30 s para `n-1`, reuso ⇒ borrar sesión + `null`, actualización absoluta del contador
- [x] `createAuthToken`: crea sesión si `useSessions`, firma JWT, emite refresh token si `shouldCreateRefreshToken` (respeta `useSessions:false` ⇒ sin refresh token; expiration = config o 30 días)
- [x] Tests unitarios/integración: roundtrip, manipulación/otro secret/prefijo inválido, rotación, gracia dentro/fuera de 30 s, generación anterior (`n-2`) siempre revoca, doble canje concurrente con update retrasado, sesión expirada, usuario no verificado/en papelera, colección incorrecta, secret rotado, `useSessions:false`

## Fase 4 — Login y emisión (RT11–RT14, RT8)

- [x] `localLogin` (`packages/core/src/local-api/auth.ts`) usa `createAuthToken` con `shouldCreateRefreshToken: Boolean(auth.refreshTokens)`; sesión con `refreshTokens.expiration` si está activo
- [x] `LoginResult` (`packages/core/src/local-api/types.ts`, `index.ts`) añade `refreshToken?: string`
- [x] `loginOperation` (`packages/core/src/auth/operations.ts`) incluye `refreshToken` en la respuesta 200 salvo `removeTokenFromResponses`
- [x] Tests: login REST/Local con flag devuelve refreshToken; sin flag no aparece; username; hooks login sin regresión; `removeTokenFromResponses` (REST) y Local API siempre lo devuelve; sesión dura `refreshTokens.expiration`

## Fase 5 — Endpoint `refresh-token` con refresh token (RT15–RT22)

- [x] `refreshOperation`: leer body; `refreshToken` string no vacío ⇒ ruta refresh token sin exigir `locals.user` ni access token vigente; sin él ⇒ flujo actual D4 intacto
- [x] Ruta refresh token: `redeemRefreshToken`, resolver usuario actual de BD, 403 `Token refresh failed` genérico en inválido/reuso, 200 `{ message, refreshedToken, refreshToken, exp, user }`, cookie `flexicms-token` (maxAge `tokenExpiration`), `removeTokenFromResponses` elimina token/exp/refreshToken
- [x] Hooks: `refresh` tras validar con el usuario resuelto (reemplazo conserva `refreshToken` del canje), `afterRefresh` tras respuesta correcta, sin hooks en inválido/reuso
- [x] Flujo actual por access token/cookie: sin cambios salvo extensión de sesión con `refreshTokens.expiration` cuando el flag está activo; 401 y hardening I3 intactos
- [x] Revisar ruta/middleware (`packages/astro/src/pages/api/[col]/refresh-token.ts`, `src/middleware.ts` si aplica) para no bloquear la petición sin sesión y mantener CSRF/CORS
- [x] Tests REST: refresco con access token expirado (3 h), reuso fuera de gracia ⇒ 403 + sesión revocada + `/me` null, generación anterior ⇒ 403, doble refresco concurrente ⇒ ambos 200 y tokens válidos pasada la gracia, colección incorrecta ⇒ 403, token ausente ⇒ flujo actual 401, refreshToken no aceptado como Bearer/cookie, cookie actualizada

## Fase 6 — Revocación, Local API y exports (RT23–RT28)

- [x] Verificar/test: logout, `allSessions=true`, `reset-password`, borrado/trash del usuario y expiración de sesión invalidan refresh tokens
- [x] `flexicms.redeemRefreshToken` (`packages/core/src/local-api/instance.ts`, `types.ts`): `{ collection, refreshToken }` ⇒ `{ collection, user, token, exp, refreshToken } | null`; sin cookies ni hooks; sin `removeTokenFromResponses`
- [x] Exports públicos en `@flexicms/core`: `createAuthToken` y `redeemRefreshToken`
- [x] Plugins sin flag: `createAuthToken({ shouldCreateRefreshToken: true })` y `redeemRefreshToken`/ruta HTTP funcionan con `useSessions` aunque `auth.refreshTokens` sea `false`; con `useSessions:false` no emiten/devuelven null
- [x] Tests: Local API login + redeem; export directo; `useSessions:false` ⇒ null; sin flag funciona para plugin

## Fase 7 — Documentación propia y specs derivadas (RT29–RT30)

- [x] `docs-flexicms/authentication/refresh-tokens.md`: cuándo usar, config, flujo login → refresh (aun con access token expirado), guardar el siguiente refresh token, rotación/gracia/concurrencia, almacenamiento seguro, `removeTokenFromResponses`, por qué el admin/`autoRefresh` no lo usa
- [x] `specs/local-api/spec.md` (L3, L24, nuevo requisito de `redeemRefreshToken`) + `specs/local-api/tasks.md`
- [x] `specs/rest-api/spec.md` (R23) + `specs/rest-api/tasks.md`: referencia a esta sub-spec para el body `{ refreshToken }` y `refreshToken` en respuestas
- [x] `specs/authentication/spec.md`: nota de extensión en B6/D1/D4/G1–G3 si procede al cerrar
- [x] `specs/README.md`: estado de `authentication/refresh-tokens` y evidencia de tests

## Fase 8 — Verificación final (DoD)

- [x] `pnpm --filter @flexicms/core typecheck`
- [x] `pnpm --filter @flexicms/astro typecheck`
- [x] Nuevas suites vitest (unit + integración REST/Local API) en verde
- [x] Suites de no regresión auth (`test/core/unit/admin-auth-options.unit.spec.ts`, `test/core/unit/password-hashing.unit.spec.ts`, `test/astro/ssr/admin-auto-auth.spec.ts` y afines) en verde
- [x] `plan.md` y `tasks.md` con el mismo `Estado` y `specs/README.md` actualizado con evidencia

## Notas

- Verificación 2026-12-30: `pnpm --filter @flexicms/core typecheck` y `pnpm --filter @flexicms/astro typecheck` en verde; `test/core/unit/refresh-tokens.unit.spec.ts` 21/21 y `test/core/integration/refresh-tokens.int.spec.ts` 3/3; regresión `admin-auth-options.unit.spec.ts`, `password-hashing.unit.spec.ts`, `admin-auto-auth.spec.ts`, `auth-hooks.int.spec.ts`, `local-api-test.int.spec.ts` 93/93.
- Dev server si hace falta verificación runtime: `astro dev --background`; en WSL usar `cmd.exe /c "pnpm ..."`.
- Tests con reloj: `vi.useFakeTimers({ now, toFake: ['Date'] })` y restaurar en `onTestFinished` (patrón de Payload).
- No usar runners ad-hoc `passed`/`failed`.
