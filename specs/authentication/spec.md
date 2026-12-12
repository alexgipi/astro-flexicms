# Spec Authentication — FlexiCMS

- **Referencia:** `docs/authentication/` (Payload): `overview.md`, `operations.md`, `jwt.md`, `cookies.md`, `api-keys.md`, `email.md`, `token-data.md`, `custom-strategies.md`.
- **Ámbito:** Subsistema de autenticación completo: config `auth` en colecciones, campos inyectados, estrategias (local, JWT, cookies, API keys, custom), operaciones REST, token data, emails y sesiones (`useSessions`). Cubre los requisitos R20–R27 de `../rest-api/spec.md`.
- **Última actualización:** 2026-09-27
- **Estado:** 100% implementado y verificado (config `auth`, campos inyectados, estrategias, R20–R27, `saveToJWT`, emails y sesiones). Ver `plan.md` y `tasks.md`.

## Requisitos

### 1. Configuración — `auth` en Collection y base config

- **A1** Propiedad `auth` en `Collection`: `true` u objeto `CollectionAuthConfig`. Con `true`, se aplican los defaults.
- **A2** Opciones de `CollectionAuthConfig`:
  - `tokenExpiration` (segundos; default `7200`) — expiración de JWT y cookie.
  - `verify` (`true` | `{ generateEmailHTML?, generateEmailSubject? }`) — requiere verificación de email.
  - `maxLoginAttempts` (default `5`; `0` desactiva) — bloqueo tras N intentos.
  - `lockTime` (ms; default `600000`) — duración del bloqueo.
  - `cookies` (`{ secure?, sameSite?, domain? }`) — atributos de la cookie HTTP-only.
  - `depth` (default `0`) — profundidad de populate del `user` al crear el JWT y bindearlo al request.
  - `disableLocalStrategy` (default `false`) — desactiva login email/password.
  - `loginWithUsername` (`true` | `{ allowEmailLogin?, requireEmail? }`) — permite login por `username`.
  - `removeTokenFromResponses` (default `false`) — oculta `token`/`refreshedToken` de las respuestas de auth.
  - `strategies` — array de estrategias custom `{ name, authenticate }` (ver C7) — `docs/authentication/custom-strategies.md`.
  - `useAPIKey` (default `false`) — habilita API keys por usuario.
  - `useSessions` (default `true`) — `false` = JWT stateless.
  - `forgotPassword` (`{ expiration?, generateEmailHTML?, generateEmailSubject? }`) — flujo de reset.
- **A3** Base config (`FlexiCmsConfig`): `secret` (string; obligatorio si alguna colección tiene `auth`; último recurso env `FLEXICMS_SECRET`), `serverURL`, `csrf[]` (whitelist de dominios para cookie auth; `serverURL` se añade por defecto), `cors[]`.
- **A4** Validación de config: `auth` requiere `secret`; `loginWithUsername` requiere campo `username`; `verify` sin campo `email` inválido; opciones numéricas con tipos válidos.
- **A5** Normalización: los campos inyectados (B1–B6) se añaden a `Collection.fields` en runtime (no en la config declarada), de modo que casting, schema y queries los traten como columnas, con acceso protegido. `knownColumns` los incluye, pero se ocultan de respuestas (B7).

### 2. Campos inyectados

- **B1** `email` — texto único e indexado, validado como email, normalizado a minúsculas. Requerido salvo `loginWithUsername.requireEmail: false`.
- **B2** `password` — nunca se devuelve en ninguna respuesta de la API; se persiste como hash bcryptjs autodescriptivo (`$2b$...`, sal embebida). Desviación: Payload separa `hash`/`salt`.
- **B3** `_verified` (boolean; `false` por defecto cuando `verify` está activo) y `_verificationToken` (hidden, token único para `verify`).
- **B4** `loginAttempts` (número) y `lockUntil` (timestamp) para el bloqueo por intentos.
- **B5** Con `useAPIKey`: `enableAPIKey` (boolean), `apiKey` (secreto, nunca devuelto) y `apiKeyIndex` (derivado hasheado para búsqueda). Desviación: Payload cifra la API key con el secret; FlexiCMS la hashea e indexa.
- **B6** Con `useSessions`: tabla interna `flexicms_sessions` (no un documento de colección) con `id`, `user_id`, `collection`, `sid`, `expiration`, `createdAt`.
- **B7** Write-protection: los campos internos (`password`, `loginAttempts`, `lockUntil`, `_verified`, `_verificationToken`, `enableAPIKey`, `apiKey`, `apiKeyIndex`) no se pueden setear libremente vía CRUD general; `password` solo se gestiona vía operaciones auth.
- **B8** `saveToJWT: boolean | string` en `CollectionField` — controla qué campos viajan en el JWT (ver §5).

### 3. Estrategias

- **C1** Local strategy (email/password, o username): verificación de hash, incremento de `loginAttempts` en fallos, bloqueo al superar `maxLoginAttempts` durante `lockTime`, reset de intentos al loguear bien. Desactivada con `disableLocalStrategy: true`.
- **C2** JWT (jose, HS256): secret procesado = SHA-256 del `secret` en hex, primeros 32 chars (compat Payload, ver `docs/authentication/jwt.md`). Claims: `id`, `email`, `collection`, `iat`, `exp` + campos `saveToJWT`. Cabecera `Authorization: JWT <token>`.
- **C3** Cookies HTTP-only `flexicms-token`: set en login/refresh/reset, limpiada en logout; atributos `secure`/`sameSite`/`domain` según `auth.cookies`; requests con cookie autenticada solo desde orígenes en `csrf[]`. Desviación de nombre vs `payload-token`.
- **C4** API keys: cabecera `Authorization: <collection-slug> API-Key <key>`; resolución por `apiKeyIndex` y comparación del hash; bindea `locals.user` con `_strategy: 'api-key'`. Con `disableLocalStrategy: true` es el único medio.
- **C5** Request user: `src/middleware.ts` resuelve el usuario (cookie, cabecera JWT o API key) para rutas de colecciones con auth y lo expone como `locals.user` (y `locals.strategy`). Desviación: Payload muta `req.user`; en Astro no es mutable, se usa `locals`.
- **C6** `_strategy` en las respuestas de auth (`local-jwt`, `api-key`, o el `name` de una estrategia custom, …) indica cómo se autenticó el usuario (ver `docs/rest-api/overview.mdx` response de `me`).
- **C7** Custom strategies (`auth.strategies`): `AuthStrategy = { name: string; authenticate: (args) => Promise<{ user, responseHeaders? }> }`. `authenticate` recibe `{ canSetHeaders, headers, flexicms, isGraphQL }` (`isGraphQL` siempre `false`; `payload` corresponde a la futura Local API — ver desviaciones). Devuelve `{ user: { collection, ...user } | null, responseHeaders?: Headers }`. Se ejecutan en orden tras las estrategias built-in (o como única vía con `disableLocalStrategy: true`); si devuelven un user, `locals.user` se bindea con `_strategy: <name>` y los `responseHeaders` se aplican a la respuesta. Cambios a las estrategias no se hot-recargan: requieren reiniciar el dev server.

### 4. Operaciones REST (R20–R27)

- **D1** POST `/api/{col}/login` (R20) — body `{ email, password }` (o `username`). Resp 200 `{ message: 'Auth Passed', user, token, exp }`. Errores: 401 credenciales inválidas, 423 usuario bloqueado (`lockUntil` vigente), 403 email sin verificar si `verify` está activo. Setea cookie.
- **D2** POST `/api/{col}/logout` (R21) — `?allSessions=false`. Resp `{ message: 'You have been logged out successfully.' }`. Elimina cookie y la sesión actual (o todas con `allSessions: true`).
- **D3** POST `/api/{col}/unlock` (R22) — body `{ email }`. Resp `{ message: 'Success' }`. Requiere autenticación (la función de access `unlock` queda diferida a la capa de access control). Consume el campo identificador accesible.
- **D4** POST `/api/{col}/refresh-token` (R23) — requiere token/cookie **no expirado**. Resp `{ message: 'Token refresh successful', refreshedToken, exp, user }`. Renueva cookie y sesión. 401 si expirado/inválido.
- **D5** POST `/api/{col}/verify/{token}` (R24) — valida `_verificationToken`, setea `_verified: true` y lo limpia. Resp `{ message: 'Email verified successfully.' }`. Solo activa con `auth.verify`. 400/404 si el token es inválido.
- **D6** GET `/api/{col}/me` (R25) — con sesión: `{ user, collection, token, exp }` donde `user` incluye `_strategy`; sin sesión: `{ user: null }`. Re-firma el token (Payload lo regenera).
- **D7** POST `/api/{col}/forgot-password` (R26) — body `{ email }`. Resp `{ message: 'Success' }` siempre (evita enumeración de emails). Genera token de reset con expiración y envía email.
- **D8** POST `/api/{col}/reset-password` (R27) — body `{ token, password }`. Resp `{ message: 'Password reset successfully.', token, user }`. Valida token no expirado, hashea la nueva contraseña, limpia el token, revoca sesiones del usuario y hace auto-login (cookie/JWT nuevo).
- **D9** Rutas solo activas para colecciones con `auth`; sin `auth` devuelven 404.

### 5. Token data (`saveToJWT`)

- **E1** `saveToJWT: true` → el campo se incluye en las claims del JWT con su nombre; `saveToJWT: 'alias'` → bajo el alias. Aplica a campos top-level y dentro de grupos (siguiendo `docs/authentication/token-data.md`).
- **E2** El JWT siempre incluye `id`, `email`, `collection`, `iat` y `exp`; el `user` bindeado a `locals.user` se puebla con `auth.depth`.

### 6. Emails

- **F1** Transporte configurable en base config via `email` adapter (`config.email`, contrato en `specs/email/spec.md`); default de desarrollo: log a consola.
- **F2** `auth.verify.generateEmailHTML({ req, token, user })` y `generateEmailSubject({ req, user })` para verificación.
- **F3** `auth.forgotPassword.expiration` (ms), `generateEmailHTML({ req, token, user })` y `generateEmailSubject({ req, user })` para reset.
- **F4** Las URLs de los emails usan `serverURL` si está definido; si no, se infieren del `req` entrante (creación vía REST).

### 7. Sesiones (`useSessions`)

- **G1** Con `useSessions: true` (default): el JWT incluye `sid`; la sesión vive en `flexicms_sessions` con expiración = `tokenExpiration`; cada request valida existencia/revocación. Con `useSessions: false`: JWT stateless.
- **G2** `logout` con `allSessions: true` elimina todas las sesiones del usuario; default, solo la actual.
- **G3** `refresh-token` renueva/rota la sesión (nuevo `sid` o extensión de expiración).

## Criterios de aceptación (Definition of Done)

- [x] A1–A5: Config `auth`, base config y validación.
- [x] B1–B8: Campos inyectados, normalización y write-protection.
- [x] C1–C7: Estrategias local, JWT, cookies, API keys y custom; `locals.user`.
- [x] D1–D9: Operaciones REST R20–R27.
- [x] E1–E2: `saveToJWT` y token data.
- [x] F1–F4: Emails de verify y forgot-password.
- [x] G1–G3: Sesiones (`useSessions`).
- [x] R20–R27 marcadas como implementadas en `../rest-api/tasks.md`.

## Fuera de alcance

- GraphQL. Las operaciones de auth **sí** están expuestas en la Local API (`flexicms.login/logout/auth/me/...`, ver `../local-api/`), pero su contrato pertenece a esa spec.
- Access control granular (funciones `access` por colección/campo): implementado en `../access-control/` (enforcement server-side); este spec solo plumb-ea `locals.user`.
- El argumento `payload` de las estrategias custom depende de la capa Local API (hasta que exista, se expone un contexto propio — ver desviaciones).
- UI del Admin Panel (login, página de reset) — regida por las specs de `specs/admin-panel`.
- Transporte de email real (SMTP, etc.) — se define solo el contrato plugable.
- Refresh token OAuth-style (access + refresh separados) — **decisión**: se sigue el modelo fiel de Payload (token único re-emitido via `refresh-token` + sesiones opcionales).

## Desviaciones del contrato

- `hash`/`salt` de Payload → `password` con hash bcryptjs autodescriptivo.
- Cookie `payload-token` → `flexicms-token`.
- Env `PAYLOAD_SECRET` → `FLEXICMS_SECRET` (o `secret` en config).
- API keys cifradas con secret → hasheadas + `apiKeyIndex`.
- Nombres FlexiCMS camelCase (`createdAt`, `updatedAt`) como Payload; se conservan `_verified`, `_verificationToken` y `_strategy` por compatibilidad con `docs/rest-api/overview.mdx`.
- `req.user` mutable → `locals.user` en el middleware de Astro.
- `authenticate` de estrategias custom recibe `flexicms` como contexto de FlexiCMS (la Local API ya está implementada); `isGraphQL` no aplica porque no hay GraphQL.
- Respuestas de las operaciones alineadas con `docs/rest-api/overview.mdx` (§ Auth Operations).