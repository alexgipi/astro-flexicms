# Spec Authentication — FlexiCMS

- **Referencia:** `docs/authentication/` (Payload): `overview.md`, `operations.md`, `jwt.md`, `cookies.md`, `api-keys.md`, `email.md`, `token-data.md`, `custom-strategies.md`.
- **Ámbito:** Subsistema de autenticación completo: config `auth` en colecciones, campos inyectados, estrategias (local, JWT, cookies, API keys, custom), operaciones REST, token data, emails, sesiones (`useSessions`) y opciones de autenticación del Admin (`admin.autoLogin`/`admin.autoRefresh`). Cubre los requisitos R20–R27 de `../rest-api/spec.md`.
- **Última actualización:** 2026-12-30
- **Estado:** 100% implementado y verificado (config `auth`, campos inyectados, estrategias, R20–R27, `saveToJWT`, emails, sesiones, política `passwordHashing` y `admin.autoLogin`/`admin.autoRefresh` I1–I6). Ver `plan.md` y `tasks.md`. Refresh tokens viven en la sub-spec `refresh-tokens/` (RT1–RT34 implementados y verificados, ver `refresh-tokens/tasks.md`).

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
  - `passwordHashing` (opcional) — override de la política global de hashing para esta colección (H1–H5).
  - `refreshTokens` (default `false`) — refresh tokens para clientes headless; contrato completo en `refresh-tokens/spec.md` (RT1–RT4). Requiere `useSessions`.
- **A3** Base config (`FlexiCmsConfig`): `secret` (string; obligatorio si alguna colección tiene `auth`; último recurso env `FLEXICMS_SECRET`), `serverURL`, `csrf[]` (whitelist de dominios para cookie auth; `serverURL` se añade por defecto), `cors[]`, `passwordHashing` (política global opcional).
- **A4** Validación de config: `auth` requiere `secret`; `loginWithUsername` requiere campo `username`; `verify` sin campo `email` inválido; opciones numéricas con tipos válidos; `passwordHashing` (global y override) con algoritmo y parámetros validados (H4).
- **A5** Normalización: los campos inyectados (B1–B6) se añaden a `Collection.fields` en runtime (no en la config declarada), de modo que casting, schema y queries los traten como columnas, con acceso protegido. `knownColumns` los incluye, pero se ocultan de respuestas (B7).

### 2. Campos inyectados

- **B1** `email` — texto único e indexado, validado como email, normalizado a minúsculas. Requerido salvo `loginWithUsername.requireEmail: false`.
- **B2** `password` — nunca se devuelve en ninguna respuesta de la API; se persiste como hash autodescriptivo en un único campo con sal embebida: bcrypt por defecto (`$2b$...`), o Argon2id (`$argon2id$...`) / scrypt (`scrypt$...`) si la política lo indica (H1–H5). Desviación: Payload separa `hash`/`salt`.
- **B3** `_verified` (boolean; `false` por defecto cuando `verify` está activo) y `_verificationToken` (hidden, token único para `verify`).
- **B4** `loginAttempts` (número) y `lockUntil` (timestamp) para el bloqueo por intentos.
- **B5** Con `useAPIKey`: `enableAPIKey` (boolean), `apiKey` (secreto, nunca devuelto) y `apiKeyIndex` (derivado hasheado para búsqueda). Desviación: Payload cifra la API key con el secret; FlexiCMS la hashea e indexa.
- **B6** Con `useSessions`: tabla interna `flexicms_sessions` (no un documento de colección) con `id`, `user_id`, `collection`, `sid`, `expiration`, `refreshCount`, `refreshedAt`, `createdAt` (las dos últimas añadidas por `refresh-tokens/` RT5 con `ensureColumns`).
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

- **D1** POST `/api/{col}/login` (R20) - body `{ email, password }` (o `username`). Resp 200 `{ message: 'Auth Passed', user, token, exp }` (+ `refreshToken` con `auth.refreshTokens`, `refresh-tokens/` RT11). Errores: 401 credenciales inválidas, 423 usuario bloqueado (`lockUntil` vigente), 403 email sin verificar si `verify` está activo. Setea cookie.
- **D2** POST `/api/{col}/logout` (R21) — `?allSessions=false`. Resp `{ message: 'You have been logged out successfully.' }`. Elimina cookie y la sesión actual (o todas con `allSessions: true`).
- **D3** POST `/api/{col}/unlock` (R22) — body `{ email }`. Resp `{ message: 'Success' }`. Requiere autenticación (la función de access `unlock` queda diferida a la capa de access control). Consume el campo identificador accesible.
- **D4** POST `/api/{col}/refresh-token` (R23) - sin `refreshToken` en el body requiere token/cookie **no expirado**: resp `{ message: 'Token refresh successful', refreshedToken, exp, user }`, renueva cookie y sesión, 401 si expirado/inválido. Con `{ refreshToken }` en el body sigue `refresh-tokens/` RT15–RT22 (funciona con access token expirado, 200 con `refreshToken` siguiente, 403 en inválido/reuso).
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

- **G1** Con `useSessions: true` (default): el JWT incluye `sid`; la sesión vive en `flexicms_sessions` con expiración = `tokenExpiration` (o `refreshTokens.expiration` cuando `auth.refreshTokens` está activo, `refresh-tokens/` RT8); cada request valida existencia/revocación. Con `useSessions: false`: JWT stateless.
- **G2** `logout` con `allSessions: true` elimina todas las sesiones del usuario; default, solo la actual.
- **G3** `refresh-token` renueva/rota la sesión (nuevo `sid` o extensión de expiración); con refresh tokens, el `sid` se conserva y la sesión se extiende con `refreshTokens.expiration` (`refresh-tokens/` RT8–RT10).

### 8. Hashing de contraseñas (`passwordHashing`)

- **H1** Política en base config `FlexiCmsConfig.passwordHashing` con override opcional en `CollectionAuthConfig.passwordHashing`. `algorithm`: `'bcrypt'` (default) | `'argon2id'` | `'scrypt'`. Opciones anidadas por algoritmo (`bcrypt`, `argon2id`, `scrypt`); el override de colección pisa solo las opciones indicadas y hereda el resto de la política global.
- **H2** Defaults: bcrypt `cost: 12` (`$2b$12$...`); Argon2id `memoryCost: 19456` KiB, `timeCost: 2`, `parallelism: 1` (`$argon2id$v=19$m=19456,t=2,p=1$...`); scrypt `cost: 32768`, `blockSize: 8`, `parallelism: 1` (`scrypt$32768$8$1$<sal>$<hash>`, `maxmem` calculado si se omite). Un solo campo `password` autodescriptivo, sin columnas `hash`/`salt`.
- **H3** Verificación polivalente por prefijo (`$2a$`/`$2b$`/`$2y$`, `$argon2id$`, `scrypt$`). Tras login correcto, si el hash almacenado no coincide con algoritmo/parámetros vigentes se rehashea con la política activa y se persiste; un login fallido no rehashea. Create/update de usuarios y reset-password hashean con la política efectiva de la colección.
- **H4** Validación: `algorithm` en el enum; bcrypt `cost` entero 4–31; Argon2id `memoryCost` 1024–4194304 KiB, `timeCost` 1–1000, `parallelism` 1–64; scrypt `cost` potencia de 2 1024–1048576, `blockSize` 1–64, `parallelism` 1–64, `maxmem` entero ≥ `128 * cost * blockSize`; errores con scope `passwordHashing.*` o `<slug>.auth.passwordHashing.*`.
- **H5** Rehash transparente del legado bcrypt coste 10 al coste vigente (u otra KDF) en el primer login correcto; no exige reseteo de contraseña.

### 9. Auto-login y auto-refresh (`admin`)

- **I1** `admin.autoRefresh?: boolean` (default `false`). Con `true` y sesión admin activa `local-jwt`, `AdminLayout` monta un componente cliente (`AutoRefresh.svelte`) que programa el refresco antes de `exp` y ejecuta `POST /api/{adminCol}/refresh-token` en segundo plano (fetch same-origin; la cookie HttpOnly viaja y el `Set-Cookie` actualiza `flexicms-token`). **No recarga ni navega la página** en el caso normal: se conserva el estado de edición. Solo navega a `/admin/login?redirect=<ruta>` si el refresco responde 401/403 (sesión inválida/revocada). No se monta con estrategias que no sean `local-jwt` (API key/custom), donde `refresh-token` no aplica.
- **I2** Ciclo de `autoRefresh`: margen de refresco = `min(60 s, 10% de tokenExpiration)` (mínimo 1 s); tras `200` usa `exp` de la respuesta o, si `removeTokenFromResponses` lo omite, `now + tokenExpiration`, y reprograma; con la pestaña oculta pausa el temporizador y al volver a visible refresca de inmediato si ya toca o redirige si la sesión caducó; los fallos de red/5xx reintentan con backoff exponencial acotado (5 s → 300 s); 401/403 redirigen a login; no se usa `location.reload()`.
- **I3** Endurecimiento de `refresh-token`/sesiones: la resolución de usuario expone `exp` (claim del JWT) en `locals.exp` para que el Admin conozca la caducidad real sin leer la cookie HttpOnly; con `useSessions`, `refreshOperation` comprueba que la sesión existe y pertenece al usuario antes de extenderla (`extendSession` devuelve `false` si falta o no coincide) y responde 401 sin emitir token ni cookie; sesiones revocadas/eliminadas dejan de refrescar.
- **I4** `admin.autoLogin?: false | { email?: string; username?: string; password?: string; prefillOnly?: boolean }` (default `false`).
  - Modo completo (`prefillOnly` ausente/`false`): el middleware de `/admin/*` intenta iniciar sesión con las credenciales configuradas cuando no hay sesión (en servidor; la contraseña no se serializa al cliente), setea la cookie `flexicms-token` (con atributos de `auth.cookies`) y redirige 302 al destino solicitado (en `/admin/login`, al `redirect` seguro o `/admin`). Nunca actúa en `/admin/logout`, `/admin/forgot-password`, `/admin/reset/*`, `/admin/verify/*`, `/admin/create-first-user` ni `/admin/unauthorized`; si falla, continúa al login sin bucle.
  - Modo `prefillOnly: true`: `/admin/login` pasa email/username/password al `LoginForm` como valores iniciales sin auto-autenticar; el usuario pulsa Login. En este modo `password` es opcional.
- **I5** Validación en `validateConfig`: `admin.autoRefresh` booleano; `admin.autoLogin` `false` o objeto con al menos `email` o `username` no vacíos, `prefillOnly` booleano si existe y `password` string no vacío obligatorio cuando `prefillOnly` no es `true`; errores con scope `admin.autoRefresh` / `admin.autoLogin.*`.
- **I6** Seguridad: `autoLogin` se recomienda condicionarlo a `process.env.NODE_ENV === 'development'` (ejemplo en `docs-flexicms/authentication/auto-login-auto-refresh.md`); si está activo en producción, el middleware emite un aviso de seguridad una vez por proceso. Solo en `prefillOnly` las credenciales llegan al formulario de login; en modo completo no se envían al cliente.

## Criterios de aceptación (Definition of Done)

- [x] A1–A5: Config `auth`, base config y validación.
- [x] B1–B8: Campos inyectados, normalización y write-protection.
- [x] C1–C7: Estrategias local, JWT, cookies, API keys y custom; `locals.user`.
- [x] D1–D9: Operaciones REST R20–R27.
- [x] E1–E2: `saveToJWT` y token data.
- [x] F1–F4: Emails de verify y forgot-password.
- [x] G1–G3: Sesiones (`useSessions`).
- [x] H1–H5: `passwordHashing` (bcrypt default, Argon2id/scrypt opt-in, override por colección, rehash al login y validación).
- [x] I1–I6: `admin.autoRefresh`/`admin.autoLogin` (validación, componente cliente sin recarga, prefillOnly/login y middleware, hardening de `refresh-token`/sesiones, aviso en producción y docs).
- [x] R20–R27 marcadas como implementadas en `../rest-api/tasks.md`.

## Sub-specs

- [`username/`](username/spec.md) — `username` auto-generado en colecciones con auth (`plan.md`, `tasks.md` propios).
- [`refresh-tokens/`](refresh-tokens/spec.md) — refresh tokens con rotación y detección de reuso (`plan.md`, `tasks.md` propios). Extiende B6 (columnas `refreshCount`/`refreshedAt` en `flexicms_sessions`), D1 (login devuelve `refreshToken`), D4 (`refresh-token` acepta `{ refreshToken }` sin access token vigente) y G1–G3 (sesión deslizante con `refreshTokens.expiration`). Contrato en `refresh-tokens/spec.md` (RT1–RT34).

## Fuera de alcance

- GraphQL. Las operaciones de auth **sí** están expuestas en la Local API (`flexicms.login/logout/auth/me/...`, ver `../local-api/`), pero su contrato pertenece a esa spec.
- Access control granular (funciones `access` por colección/campo): implementado en `../access-control/` (enforcement server-side); este spec solo plumb-ea `locals.user`.
- El argumento `payload` de las estrategias custom depende de la capa Local API (hasta que exista, se expone un contexto propio — ver desviaciones).
- UI del Admin Panel (login, página de reset) — regida por las specs de `specs/admin-panel`, salvo el prefill de `LoginForm` (`prefillOnly`) y el componente cliente de `autoRefresh` montado en `AdminLayout`, cuyo contrato vive aquí (§9).
- Transporte de email real (SMTP, etc.) — se define solo el contrato plugable.
- Refresh tokens: fuera del contrato base; ver sub-spec [`refresh-tokens/`](refresh-tokens/spec.md). El modelo base de un único token re-emitido por `refresh-token` con sesiones opcionales se mantiene como comportamiento por defecto cuando `auth.refreshTokens` está desactivado.

## Desviaciones del contrato

- `hash`/`salt` de Payload → `password` con hash autodescriptivo en un solo campo (bcrypt default; Argon2id/scrypt opt-in; sal embebida).
- Cookie `payload-token` → `flexicms-token`.
- Env `PAYLOAD_SECRET` → `FLEXICMS_SECRET` (o `secret` en config).
- API keys cifradas con secret → hasheadas + `apiKeyIndex`.
- Nombres FlexiCMS camelCase (`createdAt`, `updatedAt`) como Payload; se conservan `_verified`, `_verificationToken` y `_strategy` por compatibilidad con `docs/rest-api/overview.mdx`.
- `req.user` mutable → `locals.user` en el middleware de Astro.
- `authenticate` de estrategias custom recibe `flexicms` como contexto de FlexiCMS (la Local API ya está implementada); `isGraphQL` no aplica porque no hay GraphQL.
- Respuestas de las operaciones alineadas con `docs/rest-api/overview.mdx` (§ Auth Operations).