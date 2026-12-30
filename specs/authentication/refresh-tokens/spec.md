# Spec Refresh Tokens — FlexiCMS

- **Referencia:** Payload 4 (`payloadcms/payload` PR [#19040](https://github.com/payloadcms/payload/pull/19040), mergeado 2026-11-02), `docs/authentication/overview.md#refresh-tokens`, `docs/authentication/operations.md#refresh` y `docs/migration-guide/v4.mdx#sessions-track-their-refreshes`. Discusiones originales: [#243](https://github.com/payloadcms/payload/discussions/243), [#2601](https://github.com/payloadcms/payload/discussions/2601).
- **Ámbito:** Refresh tokens para clientes que no están siempre corriendo (apps móviles, CLIs, clientes MCP, scripts). Opción `auth.refreshTokens`, rotación con detección de reuso, ventana de gracia para refrescos concurrentes, canje en `POST /api/{col}/refresh-token` incluso con el access token expirado, revocación por sesión, Local API y exports para plugins. **Extiende** la spec padre `../spec.md` (B6, D1, D4, D8, G1–G3) y la Local API (`../../local-api/spec.md` L3, L24).
- **Última actualización:** 2026-12-30
- **Estado:** implementado y verificado (2026-12-30). Ver `plan.md` y `tasks.md`; evidencia en `test/core/unit/refresh-tokens.unit.spec.ts`.

## Relación con la spec padre

La spec `../spec.md` sigue siendo la dueña de config `auth`, JWT, cookies, sesiones, login, logout, emails y `autoRefresh`. Esta sub-spec **solo** define lo nuevo y modifica estos puntos del contrato base:

| Requisito padre | Cambio con refresh tokens |
| --- | --- |
| **B6** (`flexicms_sessions`) | La tabla interna añade `refreshCount` y `refreshedAt` (RT5). |
| **D1** (login) | Con `auth.refreshTokens`, la respuesta incluye `refreshToken` (RT11–RT13). |
| **D4** (`refresh-token`) | Acepta `{ refreshToken }` en el body sin exigir access token vigente; sin `refreshToken` en el body conserva el comportamiento actual (RT16–RT17). |
| **D8** (reset-password) | Sin cambios de contrato: al revocar sesiones, invalida también sus refresh tokens (RT25). |
| **G1–G3** (sesiones) | La sesión de un login con refresh token dura `refreshTokens.expiration` desde el último refresco, no `tokenExpiration`; el JWT/cookie sigue durando `tokenExpiration` (RT8). |
| **I1–I3** (`autoRefresh`) | Sin cambios: el panel sigue usando el flujo cookie con access token vigente. No recibe refresh tokens (RT26, fuera de alcance). |

El modelo es el de Payload 4: **un solo access token** (JWT) + **refresh token opaco** ligado a una sesión, con rotación en cada canje. No es un segundo JWT ni un access token de larga vida.

## Requisitos

### 1. Configuración

- **RT1** `CollectionAuthConfig.refreshTokens?: boolean | { expiration?: number }`.
  - Default: `false`.
  - `true` equivale a `{ expiration: 2592000 }` (30 días, en segundos).
  - `{ expiration }` sin `expiration` usa el mismo default de 30 días.
  - `expiration` es la vida de la **sesión sin refrescos** (y por tanto hasta cuándo sirve su refresh token), en segundos. No cambia `tokenExpiration`.
- **RT2** Validación en `validateConfig` / sanitizado de auth:
  - `refreshTokens` debe ser `boolean` o un objeto plano; cualquier otro valor es error de config.
  - `expiration`, si existe, debe ser un número entero finito `> 0` (segundos). Error con scope `auth.refreshTokens.expiration` / `<slug>.auth.refreshTokens.expiration`.
  - `refreshTokens` activo con `useSessions: false` es error de config: `refreshTokens requires useSessions` (scope `auth.refreshTokens` / `<slug>.auth.refreshTokens`). Con `useSessions` omitido (default `true`) es válido.
  - El servidor no arranca / `validateConfig` falla con estos errores; no se degrada silenciosamente.
- **RT3** Normalización: `normalizeAuth` (y el tipo resuelto de auth) expone `refreshTokens: false | { expiration: number }`. El resto del runtime consume siempre el valor normalizado, nunca el booleano crudo.
- **RT4** Con `refreshTokens` en `false` (default) el comportamiento existente no cambia en nada: mismo login, mismos tokens, misma expiración de sesión (`tokenExpiration`), mismo `refresh-token` por access token, sin campo `refreshToken` en ninguna respuesta. Ver también RT31.

### 2. Modelo de sesión y formato del refresh token

- **RT5** La tabla interna `flexicms_sessions` añade dos columnas:
  - `refreshCount`: número; `0` cuando es `NULL` (filas existentes y sesiones creadas antes de la feature se tratan como `0`).
  - `refreshedAt`: fecha/hora nullable; última vez que la sesión se refrescó con un refresh token.
  - Las columnas forman parte de `sessionTableFields()` y `ensureSessionsTable` aplica `ensureColumns` sobre tablas ya existentes (sin perder filas ni exigir migración al usuario; la tabla es interna de FlexiCMS). `SessionRecord` expone `refreshCount` y `refreshedAt`.
  - Payload añade estos campos a las sesiones de **todas** las colecciones auth con `useSessions`; en FlexiCMS viven en la tabla interna compartida y existen siempre que exista la tabla, con o sin `refreshTokens` activo.
- **RT6** El refresh token es una **cadena opaca** para el cliente, no un JWT, no legible y no modificable:
  - Formato versionado con prefijo `v1:`; el contenido es un JSON cifrado y autenticado con AES-256-GCM (IV aleatorio por emisión, por lo que dos emisiones con el mismo contenido producen cadenas distintas) usando una clave derivada de `config.secret` con separación de dominio (etiqueta `flexicms-refresh-token`; p. ej. SHA-256/HKDF del secret con esa etiqueta).
  - Contenido: `{ collection, sid, userID, refreshCount }`.
  - Cualquier prefijo desconocido, fallo de descifrado/autenticación o JSON inválido se trata como token inválido (nunca error 500 ni excepción hacia fuera).
  - Solo se acepta el `secret` vigente: rotar `secret` invalida todos los refresh tokens (como ya invalida JWT y API keys), sin tocar las sesiones.
- **RT7** El refresh token **no se persiste** en base de datos. Su validez se ancla a la fila de sesión (`collection` + `sid`) y a su `refreshCount`; no se añade ningún campo a los documentos de usuario ni a las respuestas de CRUD/`me`.
- **RT8** Duración de sesión con refresh tokens:
  - En un login local con `refreshTokens` activo, la sesión se crea con `expiration = now + refreshTokens.expiration` (en lugar de `tokenExpiration`). El JWT y la cookie siguen caducando a `tokenExpiration`.
  - Cada refresco correcto (con refresh token **o** con el access token/cookie, RT17) extiende la sesión a `now + refreshTokens.expiration` (ventana deslizante). Sin `refreshTokens` activo se mantiene `now + tokenExpiration` como hoy.
  - Un refresh token no caduca por sí mismo: vale mientras su sesión exista y no haya expirado (`expiration > now`).
  - Los refresh tokens emitidos para plugins vía `createAuthToken` con `shouldCreateRefreshToken` (RT29/RT31) usan `refreshTokens.expiration` si está configurado o el default de 30 días si no.
- **RT9** Ciclo de vida ligado a la sesión: eliminar la sesión (logout, `logout?allSessions=true`, reset de contraseña, limpieza de sesiones expiradas) invalida todos los refresh tokens de esa sesión. Un refresh token de una sesión inexistente o caducada es inválido.
- **RT10** El `sid` de la sesión no cambia al canjear un refresh token: los access tokens nuevos llevan el mismo `sid` y la misma sesión, que es la que se rota/extiende.

### 3. Emisión en login

- **RT11** Con `refreshTokens` activo, un login local correcto (email/password o username) devuelve, además de `token`, `exp` y `user`, un `refreshToken` de la sesión recién creada:
  - REST `POST /api/{col}/login`: `{ message: 'Auth Passed', user, token, exp, refreshToken }`.
  - Local API `flexicms.login(...)`: `LoginResult` añade `refreshToken?: string`.
  - El refresh token emitido en login lleva `refreshCount: 0` (la sesión nace con `refreshCount = 0`, `refreshedAt = null`).
- **RT12** El refresh token se emite **solo** en el login local con contraseña cuando la colección tiene `refreshTokens` activo y `useSessions`. No se emite en:
  - login por API key ni estrategias custom,
  - `me`, `reset-password`, registro/first-user, verify ni unlock,
  - refresh por access token/cookie (RT17): esa respuesta no incluye `refreshToken`.
- **RT13** `removeTokenFromResponses: true` elimina `refreshToken` de las respuestas HTTP de login y de refresh (REST), junto con `token`/`refreshedToken`/`exp` según el comportamiento actual. La cookie `flexicms-token` no cambia. En la Local API el token se expone siempre (desviación existente documentada en `../../local-api/spec.md`); `flexicms.login` devuelve `refreshToken` aunque `removeTokenFromResponses` sea `true`. Documentar que un cliente HTTP que necesite refresh tokens no debe activar `removeTokenFromResponses`.
- **RT14** `loginWithUsername` (ambos modos) y los hooks `beforeLogin`/`afterLogin` siguen funcionando igual; el refresh token se crea para la sesión del login, independientemente de si un hook transforma el `user` de la respuesta.

### 4. Operación `refresh-token` con refresh token

- **RT15** `POST /api/{col}/refresh-token` acepta body JSON `{ refreshToken: string }`. Si el body trae un `refreshToken` string no vacío, la petición toma la **ruta refresh token**:
  - No requiere access token válido, ni cookie, ni cabecera `Authorization`; funciona con el access token caducado, ausente o de otra sesión.
  - El middleware no debe rechazar la petición por falta de sesión ni bloquear la ruta: la autenticación de esta ruta es el propio refresh token.
  - Sigue siendo una ruta solo de colecciones con `auth` (404 si la colección no tiene `auth`, D9).
- **RT16** Si el body no trae `refreshToken` (ausente, no string o vacío), se mantiene **sin cambios** la ruta actual D4: requiere JWT/cookie no expirado (`local-jwt`), responde `{ message: 'Token refresh successful', refreshedToken, exp, user }`, renueva cookie y sesión, y 401 si el token no es válido/expirado o la sesión no existe (I3). Si `refreshTokens` está activo, la extensión de sesión de esta ruta usa `refreshTokens.expiration` (RT8).
- **RT17** Respuesta 200 de la ruta refresh token:
  - Body `{ message: 'Token refresh successful', refreshedToken, exp, refreshToken, user }`; `refreshedToken` es el nuevo JWT (mismas claims que el login, `tokenExpiration`, mismo `sid`), `exp` su expiración Unix en segundos, `refreshToken` el siguiente refresh token (RT18), `user` el usuario actual de BD con `collection` y campos ocultos filtrados (misma forma que la respuesta D4 actual).
  - Renueva la cookie `flexicms-token` con `refreshedToken` y `maxAge = tokenExpiration` (atributos `auth.cookies`).
  - Con `removeTokenFromResponses: true`, la respuesta HTTP elimina `refreshedToken`, `exp` y `refreshToken` (RT13); la cookie se sigue emitiendo.
- **RT18** Validación del refresh token (cualquier fallo ⇒ 403 `Token refresh failed`, mensaje genérico sin filtrar el motivo):
  - descifrado/autenticación correctos (RT6) y `collection` del token igual al slug de la ruta;
  - existe la sesión del token (`sid`) para esa colección y usuario, no ha expirado y pertenece al `userID` del token;
  - el usuario existe, no está en papelera (`trash`) y, si `auth.verify` está activo, está verificado (`_verified`);
  - el token no es un reuso fuera de la ventana de gracia (RT19).
- **RT19** Rotación, gracia y detección de reuso (con `n` = `refreshCount` actual de la sesión, `prev` = `refreshCount` del token presentado):
  - **Token vigente** (`prev === n`): la sesión pasa a `refreshCount = n + 1` y `refreshedAt = now`, se extiende `expiration = now + refreshTokens.expiration` y se emite un refresh token nuevo con `refreshCount = n + 1`. El token presentado queda consumido.
  - **Token inmediatamente anterior dentro de la gracia** (`prev === n - 1` y `now - refreshedAt < 30 s`): se acepta como refresco concurrente/duplicado. Devuelve access token nuevo y un refresh token con `refreshCount = n` (el vigente); **no** incrementa `refreshCount`, **no** modifica `refreshedAt` ni `expiration`.
  - **Reuso** (cualquier otro caso: `prev <= n - 2`, o `prev === n - 1` con `now - refreshedAt >= 30 s`): se **revoca la sesión** (se elimina la fila) y se responde 403. La revocación persiste aunque la operación termine en error; a partir de ahí cualquier refresh token de esa sesión da 403 y los access tokens con ese `sid` dejan de autenticar (G1/I3).
  - La ventana de gracia es de **30 segundos** fijos, no configurable (paridad Payload).
  - **Concurrencia**: dos canjes simultáneos del mismo token vigente deben devolver ambos 200 y emitir tokens que sigan sirviendo pasado el periodo de gracia (ambos con `refreshCount = n + 1`), sin incrementar dos veces el contador. La escritura del contador es un valor absoluto (`n + 1`), nunca un incremento relativo tipo `refreshCount = refreshCount + 1`.
- **RT20** Hooks de la colección (mismo contrato que D4/hooks):
  - Los hooks `refresh` se ejecutan **después** de validar/canjear el refresh token y de resolver el usuario, recibiendo ese usuario como `user` y en `req`/contexto (la petición cuenta como autenticada por ese usuario a efectos de hooks). Un hook que devuelve un objeto de resultado reemplaza la respuesta por defecto y conserva el `refreshToken` siguiente obtenido del canje (se añade si el objeto no lo trae); una `Response` devuelta por el hook reemplaza la respuesta completa tal cual (contrato actual de hooks).
  - `afterRefresh` se ejecuta tras emitir la respuesta correcta con el nuevo `token`/`exp`.
  - Con token inválido o reuso no se ejecuta ningún hook `refresh` (solo la revocación en el reuso).
  - El `authHookReq` debe usar el usuario resuelto desde el refresh token, no `ctx.locals.user` (que puede ser `null` con el access token caducado).
- **RT21** El `user` devuelto se lee de BD en el momento del canje (no de claims del JWT caducado), aplicando el filtrado de campos ocultos y `collection`; si el usuario fue borrado, está en papelera o dejó de estar verificado cuando aplica `verify`, el canje falla (403).
- **RT22** La ruta refresh token no ejecuta `beforeLogin`/`afterLogin`; solo los hooks de refresh indicados en RT20.

### 5. Revocación y seguridad

- **RT23** Logout y revocación:
  - `POST /api/{col}/logout` elimina la sesión actual (y con `allSessions=true` todas las del usuario) ⇒ sus refresh tokens dejan de valer (RT9).
  - `reset-password` revoca las sesiones del usuario (D8) ⇒ refresh tokens invalidados.
  - Borrar el usuario o ponerlo en papelera invalida el canje (RT18/RT21).
  - Las sesiones expiradas se limpian/ignoran igual que hoy: un refresh token de sesión expirada es inválido y no resucita la sesión.
- **RT24** El refresh token **no** es una credencial de acceso:
  - No se acepta en `Authorization`, cookie `flexicms-token`, ni como claim de JWT; la estrategia JWT y el middleware lo rechazan.
  - Solo se canjea en el body del endpoint `refresh-token` (o vía función/Local API de RT29–RT30).
  - No se devuelve nunca en `/me`, ni en respuestas de CRUD, ni se guarda en cookie (solo body JSON del login/refresh).
  - No se registra en logs de la aplicación; los errores de canje son genéricos (403) sin distinguir token inexistente, expirado, reuso o usuario no verificado.
- **RT25** Rotación de `secret`: al cambiar `config.secret`, los refresh tokens existentes dejan de descifrarse/autenticarse y son inválidos (403); las sesiones existentes no se borran. Documentar junto a la rotación de `secret` ya existente.

### 6. Local API, exports y plugins

- **RT26** La Local API (`flexicms`) añade:
  - `LoginResult.refreshToken?: string` cuando la colección tiene `refreshTokens` activo (RT11).
  - Método `flexicms.redeemRefreshToken(options: { collection: string; refreshToken: string; context?: HookContext }): Promise<RedeemRefreshTokenResult | null>`:
    - Valida y rota el refresh token con las mismas reglas que RT18–RT19 (incluida la revocación por reuso) pero **sin** manipular cookies ni ejecutar hooks de refresh (los hooks HTTP viven en la capa REST, como en el resto de la Local API).
    - Devuelve `{ collection, user, token, exp, refreshToken }` o `null` si el token es inválido/reuso/sesión inválida (no lanza por token inválido; los errores de configuración sí lanzan como en el resto de la Local API).
    - No aplica `removeTokenFromResponses` (coherente con RT13 y L23).
    - Actualizar `../../local-api/spec.md` (L3, L24 y nuevo requisito) y `../../local-api/tasks.md` al implementar.
- **RT27** `@flexicms/core` exporta en su entrada pública helpers reutilizables por plugins:
  - `createAuthToken({ collection, user, email?, shouldCreateRefreshToken?, context?/req? })` → `{ token, exp, sid?, refreshToken? }`: crea la sesión (si `useSessions`), firma el JWT y, con `shouldCreateRefreshToken: true`, emite refresh token. Es la función que usa `localLogin` internamente (refactor sin cambio de contrato).
  - `redeemRefreshToken({ collection?, refreshToken, ...contexto })` → `{ collection, user, token, exp, refreshToken } | null`: misma lógica de RT26 sin hooks ni cookies, usable desde endpoints/plugins.
  - Firmas concretas y ubicación (`packages/core/src/auth/...`) se fijan en la implementación; el contrato es el comportamiento anterior y que no dependan de una request HTTP concreta.
- **RT28** Los refresh tokens para plugins funcionan **sin** activar `auth.refreshTokens` en la colección (paridad con Payload: el plugin MCP puede repartir refresh tokens sin cambiar el esquema de la colección):
  - `createAuthToken` con `shouldCreateRefreshToken: true` emite refresh token si `useSessions` no es `false` (usa `refreshTokens.expiration` si está configurado; si no, default 30 días) aunque `refreshTokens` sea `false`.
  - `redeemRefreshToken` y la ruta HTTP aceptan cualquier refresh token cifrado válido cuya sesión/usuario sean válidos (RT18–RT19), independientemente de que `refreshTokens` esté activo en config. El flag solo controla la emisión automática en el login y la vida de sesión de RT8.
  - Con `useSessions: false` no hay refresh tokens (no hay sesión que rotar): `createAuthToken` con `shouldCreateRefreshToken` no emite refresh token y `redeemRefreshToken` devuelve `null`.

### 7. Documentación

- **RT29** Actualizar la copia de docs de Payload en `docs/authentication/` con los cambios de Payload main para refresh tokens:
  - `overview.md`: fila `refreshTokens` en la tabla de opciones de config y sección `## Refresh Tokens` (config, ejemplo REST, semántica de expiración, rotación, gracia de 30 s, reuso, requisito `useSessions`, `removeTokenFromResponses`).
  - `operations.md`: login (menciona `refreshToken` con refresh tokens) y `Refresh` (acepta `{ refreshToken }` en body y devuelve el siguiente `refreshToken`).
  - No se traen cambios de la doc de Payload no relacionados con refresh tokens (p. ej. la reescritura de `docs/plugins/mcp.mdx`, que se abordará con el plugin MCP; GraphQL no aplica en FlexiCMS).
- **RT30** Añadir guía de usuario en `docs-flexicms/authentication/refresh-tokens.md` (o sección equivalente en docs propias): cuándo usar refresh tokens (CLI/móvil/MCP), config, flujo login → guardar `refreshToken` → usar access token → `POST /refresh-token` aun expirado → guardar el siguiente, rotación obligatoria, ventana de gracia y concurrencia (single-flight), recomendaciones de almacenamiento (keychain del SO; no `localStorage` en navegador), `removeTokenFromResponses`, y por qué el admin/`autoRefresh` no los necesita.

### 8. No regresión

- **RT31** Sin `refreshTokens` activo: contrato y respuestas actuales idénticos (D1–D9, G1–G3, I1–I6); las sesiones nuevas siguen expirando con `tokenExpiration`; ninguna respuesta añade `refreshToken`.
- **RT32** `admin.autoRefresh` (I1–I3) sigue funcionando sin cambios y no usa refresh tokens; `me`, `logout`, `verify`, `forgot-password`, `reset-password`, `unlock`, API keys y estrategias custom mantienen su contrato.
- **RT33** La tabla `flexicms_sessions` existente se actualiza de forma idempotente al arrancar (`ensureColumns`): filas antiguas con `refreshCount`/`refreshedAt` nulos siguen sirviendo para autenticar y cuentan como `refreshCount = 0`. No se requiere migración manual del usuario ni cambios en colecciones de usuario.
- **RT34** El `refresh-token` por access token/cookie existente (D4/I3) sigue respondiendo igual (salvo la extensión de sesión con `refreshTokens.expiration` cuando el flag está activo, RT8), incluido el hardening de sesión de I3 y la cookie `flexicms-token`.

## Criterios de aceptación (Definition of Done)

- [x] RT1–RT4: config `refreshTokens` tipada, normalizada, validada (incl. `useSessions` obligatorio) y sin cambios con el flag apagado.
- [x] RT5–RT10: columnas de sesión con actualización idempotente, refresh token opaco cifrado `v1:` no persistido, duración deslizante y `sid` estable.
- [x] RT11–RT14: login REST y Local API devuelven `refreshToken` cuando aplica; `removeTokenFromResponses` y username/hooks respetados; no se emite en otros flujos.
- [x] RT15–RT22: `POST /refresh-token` con `refreshToken` funciona con access token expirado, rota con gracia 30 s, detecta reuso y revoca, soporta concurrencia y hooks; la ruta por access token sigue intacta.
- [x] RT23–RT25: logout/allSessions/reset/trash/expiración revocan; el refresh token solo sirve en el canje; rotación de secret invalida.
- [x] RT26–RT28: Local API (`login` + `redeemRefreshToken`) y exports `createAuthToken`/`redeemRefreshToken` para plugins, incluido uso sin flag activo y rechazo con `useSessions: false`.
- [x] RT29–RT30: docs de Payload actualizadas en `docs/authentication/overview.md` y `operations.md`, y guía `docs-flexicms/authentication/refresh-tokens.md`.
- [x] RT31–RT34: no regresión verificada con tests; esquema existente actualizado sin migración manual.
- [x] Evidencia de tests (vitest): `test/core/unit/refresh-tokens.unit.spec.ts` (21/21) y `test/core/integration/refresh-tokens.int.spec.ts` (3/3) cubren config/criptografía/rotación-gracia-reuso y REST/Local API (login con refresh token tras expirar access token, reuso fuera de gracia, reuso de generación anterior, doble refresco concurrente, logout/allSessions, reset-password, usuario no verificado/en papelera, colección incorrecta, `removeTokenFromResponses`, `useSessions:false`, secret rotado, auth token/cookie intacto y D4). Regresión: `admin-auth-options.unit.spec.ts`, `password-hashing.unit.spec.ts`, `admin-auto-auth.spec.ts`, `auth-hooks.int.spec.ts` y `local-api-test.int.spec.ts` en verde.
- [x] `specs/README.md` con fila `authentication/refresh-tokens` actualizada, y referencias en `../../local-api/` y `../../rest-api/` (R23) actualizadas al cerrar la implementación.

## Fuera de alcance

- GraphQL.
- Refresh tokens en el Admin Panel / cookie HttpOnly para `autoRefresh` (recuperación del panel tras suspensión de pestaña más allá de `tokenExpiration`): mejora futura; hoy el panel usa el flujo cookie D4/I1–I3 y no recibe `refreshToken`.
- Gracia o expiración configurables (la gracia es fija en 30 s; `expiration` sí es configurable).
- Gestión de dispositivos/sesiones en el Admin (listar/revocar sesiones por dispositivo) y UI asociada.
- Flujo OAuth completo (authorization code, consent, etc.): eso pertenece al plugin MCP; aquí solo se exponen los helpers RT27–RT28.
- Actualizar la copia `docs/plugins/mcp.md` (doc de plugin, con cambios ajenos a core) ni `docs/graphql/` (GraphQL fuera de FlexiCMS).
- Migraciones de colecciones de usuario: `flexicms_sessions` es tabla interna gestionada por FlexiCMS.

## Desviaciones respecto a Payload

- **Almacenamiento**: mismas columnas lógicas `refreshCount`/`refreshedAt`, pero en la tabla interna `flexicms_sessions` (con `ensureColumns`), no en un campo `sessions` de cada usuario; los usuarios de FlexiCMS no tienen que generar migraciones.
- **Cifrado**: Payload usa `payload.encrypt`/`decrypt` con prefijo `v1:`. FlexiCMS usa AES-256-GCM con clave derivada de `config.secret` y dominio propio, también con prefijo `v1:`; el contrato visible (opaco, autenticado, solo secret actual) es equivalente.
- **`removeTokenFromResponses`**: igual en REST; la Local API de FlexiCMS expone siempre los tokens (convención ya documentada en `local-api`), mientras Payload también los elimina en `loginLocal`.
- **Extensión de sesión con `refreshTokens` activo**: en FlexiCMS cualquier refresco correcto (también el de cookie/access token) extiende la sesión con `refreshTokens.expiration`; se explicita para que `autoRefresh` no acorte una sesión de 30 días a `tokenExpiration`.
- **Local API**: se añade `flexicms.redeemRefreshToken` (Payload no lo añade en la PR; expone la función de core para plugins).
- **Validación más estricta**: `expiration` entero positivo validado en config (Payload no lo valida explícitamente en la PR). Códigos y mensajes: 403 `Token refresh failed` para token de refresh inválido/reuso (Payload: 403 genérico); la ruta por access token mantiene 401 como hoy.
