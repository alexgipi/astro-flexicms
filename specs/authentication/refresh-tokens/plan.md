# Plan Refresh Tokens — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`) y enfoque para cubrir las brechas.

- **Última actualización:** 2026-12-30
- **Estado:** implementado y verificado — Fases 1–8 completadas (2026-12-30).

## Estado actual (implementado, base sobre la que se construye)

- Config `auth` tipada y normalizada (`packages/core/src/flexi/types.ts`, `packages/core/src/auth/fields.ts`) con validación en `packages/core/src/flexi/config-helpers.ts`.
- Sesiones en tabla interna `flexicms_sessions` (`packages/core/src/auth/sessions.ts`): `createSession`, `findSession`, `extendSession` (devuelve `false` si no existe o no coincide el usuario, hardening I3), `deleteSession`, `deleteSessionsForUser`; tabla creada en `ensureSchema` vía `ensureSessionsTable` (hoy solo `createTable` + `ensureIndexes`).
- Login local en `localLogin` (`packages/core/src/local-api/auth.ts`): crea sesión de `tokenExpiration`, firma JWT y devuelve `{ token, user, exp }`.
- Ruta `POST /api/{col}/refresh-token` (`refreshOperation` en `packages/core/src/auth/operations.ts`): exige `locals.user` con estrategia `local-jwt`, extiende sesión y re-firma; 401 si no; respuesta `{ message, refreshedToken, exp, user }` + cookie `flexicms-token`; `removeTokenFromResponses` ya filtra token/exp. Hooks `refresh` (reemplazo) y `afterRefresh`.
- `logout`/`logout?allSessions=true` y `reset-password` borran sesiones; `me` re-firma token; `admin.autoRefresh` (`AutoRefresh.svelte`) usa el flujo cookie.
- Local API con `login`, `auth`, etc. (`packages/core/src/local-api/instance.ts`, `types.ts`); sin operación de refresh.
- Docs de referencia `docs/authentication/overview.md` y `operations.md` ya sincronizadas con los cambios de refresh tokens de Payload main (RT29).

## Análisis de la PR de Payload #19040 (resumen)

Lo que hace Payload y cómo se mapea:

| Aspecto | Payload | FlexiCMS |
| --- | --- | --- |
| Config | `refreshTokens: boolean \| { expiration? }`, default `false`, `true` ⇒ 30 días (`defaultRefreshTokenExpiration = 2592000`). Requiere `useSessions` (error en `sanitize`). | Igual (RT1–RT3); añadimos validación de `expiration` entero positivo. |
| Sesión | Campos `refreshCount` (number) y `refreshedAt` (date) en el array `sessions` del usuario, siempre con `useSessions`; migración en SQL. | Columnas `refreshCount`/`refreshedAt` en `flexicms_sessions`, añadidas con `ensureColumns` (sin migración de usuario) (RT5). |
| Refresh token | `payload.encrypt(JSON)` con prefijo `v1:`, contenido `{ collection, sid, userID, refreshCount }`; no se guarda en BD; `decrypt` solo con el secret actual. | Igual contrato, AES-256-GCM con clave derivada del secret (dominio `flexicms-refresh-token`) (RT6–RT7). |
| Emisión | `createAuthToken` acepta `shouldCreateRefreshToken`; `loginOperation` lo activa con `Boolean(auth.refreshTokens)`; `loginLocal`/`loginWithCookie`/GraphQL borran `refreshToken` con `removeTokenFromResponses`. | `localLogin` usa `createAuthToken`; REST filtra; Local API mantiene la exposición de tokens actual (RT11–RT13, RT27). |
| Canje | `refreshOperation` bifurca por `args.refreshToken` (body/GraphQL): `refreshWithRefreshToken` → `redeemRefreshToken`, sin `req.user`; si no, flujo actual con `req.user`. | `refreshOperation` lee `refreshToken` del body antes de exigir `locals.user`; misma bifurcación (RT15–RT17). |
| Rotación/reuso | Contador `n`: `prev===n` → sube a `n+1`, `refreshedAt=now`, extiende sesión `expiration`; `prev===n-1` dentro de 30 s → acepta y reemite con `n` sin avanzar; resto → `revokeSession` y 403. Escritura absoluta de `refreshCount` para carreras. | Igual (RT19), con prueba explícita de concurrencia con update retrasado como en `test/auth/refresh-tokens/int.spec.ts` de Payload. |
| Extensión de sesión | `addSessionToUser` usa `sessionExpiration = getRefreshTokenExpiration` si `shouldCreateRefreshToken`; `redeem` extiende con la misma; el flujo por access token no pasa `sessionExpiration` (queda `tokenExpiration`). | Unificamos: con `refreshTokens` activo **todo** refresco extiende con `refreshTokens.expiration` (RT8), para no acortar sesiones de 30 días desde `autoRefresh`/cookie. |
| Hooks | `refresh` hook recibe `user` y `req.user=user` en la ruta refresh token; un hook que reemplaza el token conserva el `refreshToken` del canje; `afterRefresh` se ejecuta después. | Mismo contrato adaptado a `ctx.locals.user`/`authHookReq` (RT20). |
| Revocación | Logout/reset borran sesión; `redeem` rechaza sesión ausente/expirada, usuario en trash o no verificado; `revokeSession` en reuso. | Igual (RT18, RT21, RT23). |
| Exports | `createAuthToken` y `redeemRefreshToken` exportados en el índice del paquete; `redeemRefreshToken` sirve a plugins sin flag `refreshTokens` activo (usa default 30 días). | Export público desde `@flexicms/core` + método Local API `redeemRefreshToken`; mismo comportamiento sin flag y rechazo con `useSessions:false` (RT26–RT28). |
| Respuestas/errores | 200 con `refreshToken`; token inválido/reuso ⇒ 403; `removeTokenFromResponses` borra `refreshToken`. | Igual; la ruta por access token mantiene 401 actual (RT17–RT18). |

## Decisiones de diseño (tomadas)

1. **Tabla interna, no campos en usuario.** `flexicms_sessions` es nuestra (no se expone como documento); añadir `refreshCount`/`refreshedAt` con `ensureColumns` evita imponer migraciones a los usuarios, a diferencia de Payload.
2. **Refresh token autenticado y sin estado en BD.** AES-256-GCM + JSON + `v1:` (IV aleatorio, clave `SHA-256(secret || 'flexicms-refresh-token')` o HKDF equivalente). No se guarda token ni hash: el estado de rotación es el contador de la sesión, lo que permite el canje concurrente y que plugins emitan tokens con `createAuthToken` sin tocar el esquema. Mismo modelo probado de Payload; se usa GCM (autenticado) en lugar de CBC.
3. **`removeTokenFromResponses` con paridad REST.** En HTTP borra `refreshToken` junto a `token`/`refreshedToken`/`exp`; la Local API mantiene su convención de exponer siempre los tokens (L23), documentado en la spec y en la guía.
4. **Panel sin refresh tokens.** El admin y `autoRefresh` siguen con cookie + access token (D4/I1–I3). No se emite ni guarda refresh token en cookie para el panel; la recuperación tras expirar con pestaña suspendida queda como mejora futura fuera de alcance.
5. **Vida de sesión deslizante unificada** con `refreshTokens` activo: login y cualquier refresco correcto (refresh token o access token) ponen `expiration = now + refreshTokens.expiration`. El JWT/cookie sigue con `tokenExpiration`.
6. **Gracia fija de 30 s** y escritura **absoluta** de `refreshCount = n + 1`; el camino de gracia devuelve token con el `refreshCount` actual sin avanzar ni extender. `refreshedAt` se actualiza solo al avanzar el contador.
7. **Reuso = revocar sesión** (no solo rechazar el token). La revocación se persiste antes de responder 403; no se ejecutan hooks `refresh` en ese caso.
8. **403 para la ruta refresh token** (coherente con Payload y con "credenciales de refresh inválidas"), **401 se mantiene** para la ruta por access token. Mensaje genérico `Token refresh failed`.
9. **Plugins sin flag**: `createAuthToken({ shouldCreateRefreshToken: true })` y `redeemRefreshToken` funcionan con `useSessions` aunque `auth.refreshTokens` sea `false` (default 30 días); el flag solo controla la emisión automática en login y la vida de sesión de RT8. Con `useSessions: false` no hay refresh tokens.
10. **Secret actual solamente**: rotar `secret` invalida refresh tokens (y JWT/API keys); no se aceptan secrets anteriores.

## Brechas frente al contrato

| # | Brecha | Requisito | Impacto |
| --- | --- | --- | --- |
| G1 | No existe `auth.refreshTokens` ni validación/normalización | RT1–RT4 | No se puede configurar |
| G2 | `flexicms_sessions` sin `refreshCount`/`refreshedAt`; `ensureSessionsTable` no aplica `ensureColumns` | RT5, RT33 | Sin estado de rotación |
| G3 | No hay cifrado/emisión/validación de refresh tokens ni rotación/gracia/reuso | RT6–RT10, RT18–RT19 | Sin refresh tokens |
| G4 | `localLogin` no emite refresh token ni crea sesión con `refreshTokens.expiration`; REST login no lo devuelve | RT8, RT11–RT14 | Clientes no reciben refresh token |
| G5 | `refreshOperation` exige `locals.user` siempre; no lee `refreshToken` del body; sin hooks sobre usuario resuelto | RT15–RT22 | No se puede refrescar con access token expirado |
| G6 | Sin helpers públicos ni método Local API; `LoginResult` sin `refreshToken` | RT26–RT28 | Plugins/MCP/CLI server-side sin herramientas |
| G7 | Documentación propia y specs derivadas sin refrescar | RT29–RT30, DoD | Documentación incompleta |

## Enfoque de implementación

1. **Config (RT1–RT4)** — `packages/core/src/flexi/types.ts`: `RefreshTokensAuthConfig = { expiration?: number }`, `refreshTokens?: boolean | RefreshTokensAuthConfig` en `CollectionAuthConfig`; tipo resuelto `{ expiration: number } | false`. `normalizeAuth` (`packages/core/src/auth/fields.ts`) normaliza default 30 días. `validateConfig`/`config-helpers.ts`: shape, entero positivo, `useSessions !== false`; scopes `auth.refreshTokens*`/`<slug>.auth.refreshTokens*`.
2. **Sesiones (RT5, RT9, RT33)** — `packages/core/src/auth/sessions.ts`: columnas `refreshCount` (number), `refreshedAt` (date) en `sessionTableFields`/`SessionRecord`; `ensureSessionsTable` llama `ensureColumns(db, SESSIONS_TABLE, sessionTableFields())` (idempotente; cubrir tablas existentes). Helpers para actualizar contador/refreshedAt/expiration de forma atómica por fila (`updateSessionRefresh` o similar) y mantener `extendSession`.
3. **Núcleo de tokens (RT6–RT8, RT19)** — nuevo `packages/core/src/auth/refresh-tokens.ts`: `encryptRefreshToken`/`decryptRefreshToken` (AES-256-GCM, clave derivada del secret, prefijo `v1:`, IV aleatorio, JSON `{ collection, sid, userID, refreshCount }`), `createRefreshToken`, `getRefreshTokenExpiration` (config o 30 días), `redeemRefreshToken` (validación completa RT18–RT19, devuelve `null` en inválido/reuso), `createAuthToken` (sesión + JWT + refresh token opcional). Sin imports circulares: recibir `config`/`db`/contexto por parámetro o usar helpers existentes sin depender de `local-api` (revisar ciclos `auth` ↔ `local-api`).
4. **Login (RT11–RT14, RT8)** — `localLogin` en `packages/core/src/local-api/auth.ts` delega en `createAuthToken` con `shouldCreateRefreshToken: Boolean(auth.refreshTokens)`; sesión con `refreshTokens.expiration` si aplica; `LoginResult.refreshToken?` en `local-api/types.ts`; `loginOperation` añade `refreshToken` al body salvo `removeTokenFromResponses`; cookie sin cambios.
5. **Endpoint refresh (RT15–RT22, RT8)** — `refreshOperation` en `packages/core/src/auth/operations.ts`: leer body primero; si `refreshToken` string no vacío → ruta refresh token (sin exigir `locals.user`, resolver usuario por `redeemRefreshToken`, ejecutar hooks `refresh` con `authHookReq` de ese usuario conservando `refreshToken` del canje, responder 200/403, cookie con nuevo JWT, `afterRefresh`); si no → flujo actual con extensión `refreshTokens.expiration` cuando aplique. Revisar middleware/ruta `packages/astro/src/pages/api/[col]/refresh-token.ts` para que no bloquee la petición sin sesión.
6. **Local API y exports (RT26–RT28)** — `FlexiCms.redeemRefreshToken` en `instance.ts`/`types.ts`; exportar `createAuthToken` y `redeemRefreshToken` en la entrada pública de `@flexicms/core`; sin hooks ni cookies en el método Local API; sin flag requerido para helpers; `useSessions:false` ⇒ sin emisión/null.
7. **Revocación/seguridad (RT23–RT25)** — verificar que logout/allSessions/reset-password ya borran sesiones y cubrir con tests; no exponer refresh token en `me`/CRUD; revisar logs; rotación de secret (test).
8. **Docs (RT29–RT30)** — `docs-flexicms/authentication/refresh-tokens.md`; en la fase de cierre actualizar `specs/local-api/spec.md` + `tasks.md`, `specs/rest-api/spec.md` (R23) y `specs/README.md`.

## Rutas y símbolos clave

- `packages/core/src/auth/sessions.ts` — tabla/CRUD de sesiones.
- `packages/core/src/auth/operations.ts` — `loginOperation`, `refreshOperation`, `logoutOperation`, `meOperation`, `resetPasswordOperation`.
- `packages/core/src/local-api/auth.ts` — `localLogin`, `localResetPassword`, etc.
- `packages/core/src/local-api/instance.ts`, `types.ts`, `index.ts` — superficie Local API y exports.
- `packages/core/src/auth/fields.ts` — `normalizeAuth`.
- `packages/core/src/flexi/types.ts`, `packages/core/src/flexi/config-helpers.ts` — config y validación.
- `packages/astro/src/pages/api/[col]/refresh-token.ts` — ruta Astro.
- `packages/core/src/auth/index` / entrada pública del paquete — exports nuevos.

## Riesgos y mitigaciones

- **Carrera en el contador**: dos canjes leen `n` y escriben `n+1` absoluto; no usar incremento relativo. Probar con `db.update` retrasado como Payload. Evitar que un canje lea `n+1` y otro escriba `n+1` con `refreshedAt` pisado de forma inconsistente: actualizar contador+refreshedAt+expiration en la misma escritura.
- **Atomicidad del reuso**: borrar sesión y responder 403 aunque falle el hook posterior; no capturar el borrado en una transacción que se revierta.
- **Importaciones circulares** `auth/refresh-tokens` ↔ `local-api` ↔ `collections`: pasar `db`/`config` por parámetro, como hacen `usernames.ts`/`sessions.ts`.
- **Secret ausente en tests/unit**: la clave derivada exige `config.secret`; validar antes y devolver `null`/error controlado si falta (la config ya exige secret con auth).
- **Middleware Astro**: no convertir la ruta refresh-token en pública para otras operaciones; solo esa ruta usa el body, y `locals.user` puede ser `null` sin romper CSRF/CORS.
- **Cookies y `removeTokenFromResponses`**: con `removeTokenFromResponses` activo el refresh token no llega al cliente HTTP; documentarlo y cubrir test. Mantener la cookie de access token.
- **Sesiones previas**: `ensureColumns` debe ser idempotente en todos los adaptadores (SQL y Mongo/memory); filas con `refreshCount` nulo tratadas como 0.
- **Hooks**: no romper el contrato actual de hooks `refresh` (reemplazo por retorno) ni `afterRefresh`; para la ruta refresh token el `req` del hook debe llevar el usuario resuelto.
- **Compatibilidad**: con `refreshTokens` desactivado no debe aparecer `refreshToken` en ninguna respuesta ni cambiar expiraciones.

## Notas de verificación

- **Cierre (2026-12-30):** `test/core/unit/refresh-tokens.unit.spec.ts` 21/21 y `test/core/integration/refresh-tokens.int.spec.ts` 3/3; typechecks `@flexicms/core` y `@flexicms/astro` en verde; regresión auth/local-api 93/93 (`admin-auth-options.unit.spec.ts`, `password-hashing.unit.spec.ts`, `admin-auto-auth.spec.ts`, `auth-hooks.int.spec.ts`, `local-api-test.int.spec.ts`). Implementación: `packages/core/src/auth/refresh-tokens.ts`, `sessions.ts`, `fields.ts`, `operations.ts`, `flexi/types.ts`, `flexi/config-helpers.ts`, `local-api/{auth,instance,types,index}.ts`, `core/src/index.ts`; guía `docs-flexicms/authentication/refresh-tokens.md`.
- Unitarios (`test/core/unit/`): normalización/validación de `refreshTokens` (true/false/objeto, expiraciones inválidas, `useSessions:false`), cifrado/descifrado (roundtrip, manipulación, prefijo, secret distinto), rotación/gracia/reuso con reloj simulado (`vi.useFakeTimers` solo `Date`), default 30 días.
- Integración REST/Local (`test/core/integration/` y `test/rest-api/`): login devuelve `refreshToken`; tras avanzar el reloj 3 h el access token viejo da `user: null` en `/me` y el refresh canjea 200 con tokens nuevos; reuso fuera de gracia ⇒ 403 y `/me` con el token nuevo da null; token de generación anterior justo tras dos canjes ⇒ 403; doble refresco concurrente (update retrasado) ⇒ ambos 200 y tokens válidos pasada la gracia; `refreshToken` de otra colección ⇒ 403; usuario no verificado/en papelera ⇒ 403; logout/allSessions/reset-password invalidan; `removeTokenFromResponses`; `useSessions:false` rechazado en config; secret rotado ⇒ 403; flujo por cookie/access token intacto y `autoRefresh` sin regresión (suite `test/astro/ssr/admin-auto-auth.spec.ts`); Local API `login` + `redeemRefreshToken`; `createAuthToken` con plugin sin flag.
- Comandos: `pnpm --filter @flexicms/core typecheck`, `pnpm --filter @flexicms/astro typecheck`, suites vitest nuevas y existentes de auth (`test/core/unit/password-hashing.unit.spec.ts`, `test/astro/ssr/admin-auto-auth.spec.ts`, `test/rest-api/...`).
