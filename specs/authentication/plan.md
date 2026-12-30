# Plan Authentication — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`).

- **Última actualización:** 2026-12-30
- **Estado:** 100% implementado — autenticación REST, middleware, sesiones, emails, operaciones R20–R27, política `passwordHashing` (bcrypt default, Argon2id/scrypt opt-in con override por colección) y `admin.autoRefresh`/`admin.autoLogin` (I1–I6) implementados y verificados.

## Estado actual (implementado)

- `Collection.auth` y las opciones globales de autenticación están tipadas y validadas.
- Los campos auth se resuelven en runtime; password, API keys y tokens se protegen en las respuestas.
- JWT, cookies HTTP-only, API keys, CSRF, middleware y estrategias custom están implementados.
- Las operaciones REST de login, logout, unlock, refresh, me, verify, forgot-password y reset-password están implementadas.
- Las sesiones y el transporte de email configurable están implementados.
- `passwordHashing` global (`FlexiCmsConfig.passwordHashing`) con override opcional `auth.passwordHashing` (H1–H5): hash autodescriptivo en un campo `password`, bcrypt coste 12 por defecto, Argon2id (`@node-rs/argon2`) y scrypt (`node:crypto`) opt-in, verificación multi-formato y rehash transparente al login correcto (`packages/core/src/auth/password.ts`, `test/core/unit/password-hashing.unit.spec.ts`).
- `admin.autoRefresh` y `admin.autoLogin` (I1–I6): tipos/validación en core, `AutoRefresh.svelte` montado en `AdminLayout` (refresco silencioso sin recarga, visibilidad de pestaña, reintentos con backoff, redirección a login solo con 401/403), `exp` expuesto en `locals.exp`, hardening de sesiones en `refresh-token`, auto-login completo en middleware y `prefillOnly` en `LoginForm`, aviso de producción y docs. Evidencia: `test/core/unit/admin-auth-options.unit.spec.ts`, `test/astro/ssr/admin-auto-auth.spec.ts`.
- Las limitaciones de access granular y Local API se documentan en sus specs correspondientes.

## Estado frente al contrato

Las brechas G1–G9 están resueltas. La implementación de autenticación está verificada mediante typecheck, build y pruebas runtime del flujo completo. Las futuras extensiones, como Local API o access granular, se mantienen en sus specs específicas.

### Fase 10 — Auto-login y auto-refresh (I1–I6)

- **Tipos y validación**: `AdminAutoLoginConfig` y `admin.autoRefresh`/`admin.autoLogin` en `packages/core/src/flexi/types.ts`; validación en `packages/core/src/flexi/config-helpers.ts` (`validateAdminAutoOptions`); helpers en `packages/core/src/auth/admin-auto.ts` (config activa, `prefillOnly`, condición/aviso de producción).
- **Auto-refresh**: `packages/astro/src/lib/admin-auto-refresh.ts` (margen `min(60 s, 10%)`, delay, exp derivado, backoff) y `packages/astro/src/components/admin/AutoRefresh.svelte` montado por `AdminLayout.astro` solo con sesión `local-jwt` y `admin.autoRefresh`. Llama a `POST /api/{adminCol}/refresh-token` same-origin sin recargar; pausa con pestaña oculta; redirige a `/admin/login?redirect=…` solo con 401/403. `RequestUserResolution.exp`/`locals.exp` exponen la caducidad del JWT.
- **Hardening de refresh**: `extendSession` (`packages/core/src/auth/sessions.ts`) devuelve `false` si la sesión no existe o no pertenece al usuario; `refreshOperation` (`packages/core/src/auth/operations.ts`) responde 401 sin token ni cookie cuando no puede extenderla.
- **Auto-login**: `packages/astro/src/lib/admin-auto-login.ts` (`attemptAdminAutoLogin`, `resolveAdminAutoLoginTarget`, `sanitizeAdminRedirect`, `isAdminAutoLoginPath`) y middleware; `login.astro` pasa `prefill` a `LoginForm.svelte` solo con `prefillOnly: true`; `auth.username` añadido a los 4 catálogos.
- **Docs**: `docs-flexicms/authentication/auto-login-auto-refresh.md` con el ejemplo `process.env.NODE_ENV` y la explicación de que `autoRefresh` no recarga la página.

## Enfoque de implementación (por capas)

1. **Capa config** — Tipos en `src/lib/flexi/types.ts`: `CollectionAuthConfig` (`tokenExpiration`, `verify`, `maxLoginAttempts`, `lockTime`, `cookies`, `depth`, `disableLocalStrategy`, `loginWithUsername`, `removeTokenFromResponses`, `strategies`, `useAPIKey`, `useSessions`, `forgotPassword`), `Collection.auth`, `CollectionField.saveToJWT`, y en `FlexiCmsConfig`: `secret`, `serverURL`, `csrf`, `cors`, `email`. Validación en `src/lib/flexi/config-helpers.ts` (A4). Normalización `resolveAuthFields` en `src/lib/auth/fields.ts` que inyecta B1–B5 en `collection.fields` en runtime (A5).
2. **Capa credenciales** — `packages/core/src/auth/password.ts`: `hashPassword`/`verifyPassword` con bcryptjs (default, coste 12), Argon2id (`@node-rs/argon2`) y scrypt (`node:crypto`) opt-in vía `passwordHashing` global + `auth.passwordHashing`; `resolvePasswordHashing`/`needsPasswordRehash` y rehash al login; gestión de `loginAttempts`/`lockUntil`. Aplicar hash automático en create/update de usuarios con la política efectiva y ocultar `password`/`apiKey`/=` de las respuestas (B7, H1–H5).
3. **Capa tokens** — `src/lib/auth/jwt.ts` con `jose` (HS256): procesado del secret (SHA-256 → hex → primeros 32 chars), `signToken`/`verifyToken`, claims `{ id, email, collection, iat, exp }` + `saveToJWT`. Recolección de token data en `src/lib/auth/token-data.ts` (E1–E2).
4. **Capa request** — `src/middleware.ts`: para rutas de colecciones con auth, resolver `locals.user`/`locals.strategy` desde cookie (`src/lib/auth/cookies.ts`, `flexicms-token`), cabecera `Authorization: JWT <token>`, o API key (`src/lib/auth/api-keys.ts`, hash + índice + cabecera `<slug> API-Key <key>`). Las estrategias custom (`auth.strategies`) se ejecutan en orden tras las built-in; sus `responseHeaders` se aplican mutando el `Response` devuelto por `next()` en el middleware. Chequeo CSRF (`csrf[]` + Origin) para autenticación por cookie.
5. **Capa operaciones** — rutas `src/pages/api/[col]/login.ts`, `logout.ts`, `unlock.ts`, `refresh-token.ts`, `me.ts`, `forgot-password.ts`, `reset-password.ts`, `verify/[token].ts`; cada una valida `collection.auth` → 404 si no (D9) y responde con los contratos de `docs/rest-api/overview.mdx`. Errores: 400/401/403/423 según D1–D8.
6. **Capa sesiones** — `src/lib/auth/sessions.ts` + tabla interna `flexicms_sessions` creada en `ensureSchema` (adaptando `src/lib/collections.ts`); claim `sid` y validación por sesión cuando `useSessions` (G1–G3).
7. **Capa emails** — adapter `config.email` (default consola cuando no se configura); templates de `verify` y `forgotPassword` con `generateEmailHTML`/`generateEmailSubject` (F1–F4).

## Orden sugerido

1. G1/G2 (config + normalización) → 2. G3 (hash/block) → 3. G4 (JWT) → 4. G5/G6 (cookies/API keys/middleware) → 5. G7 (R20–R27) → 6. G8 (sesiones) → 7. G9 (emails).

## Dependencias a añadir

- `bcryptjs` (hashing, pure JS — decision de proyecto).
- `jose` (JWT — decision de proyecto).

## Riesgos

- **Middleware global**: solo debe resolver el usuario para rutas de colecciones con auth y no tocar las rutas actuales (R1–R16, globals). Usar `locals` sin alterar handlers existentes hasta que sea necesario.
- **Campos inyectados y `knownColumns`**: al inyectar campos en runtime, `select`/`sort`/`casting` los ven; asegurar que `password`, `apiKeyIndex`, `_verificationToken`, `loginAttempts`, `lockUntil` se ocultan por defecto de las respuestas de collection.
- **Colisión de rutas en Astro**: `[col]/verify/[token].ts` y `[col]/[id].ts` coexisten; `count.ts` ya demuestra que Astro prioriza la ruta estática (`verify`) sobre la dinámica (`[id]`). Verificar con pruebas.
- **Reloj/expiración**: `exp` en segundos Unix del servidor; `lockUntil` y `expiration` de sesiones y reset tokens usan la misma fuente.
- **Rotación de `secret`**: invalida JWT firmados y, con API keys hasheadas, deja sin efecto las claves existentes (documentar como en Payload).
- **Respuestas de CRUD existentes**: no romper el contrato `{ message, doc }` etc.; los campos ocultos se filtran en la capa de proyección/serialización, no en el adaptador de BD.
- **`useSessions: false` vs sesiones**: mantener ambos modos; el middleware no debe exigir tabla de sesiones en modo stateless.
- **Estrategias custom**: solo en colecciones con `auth`; ejecución en orden (built-in → custom); `responseHeaders` se aplican desde el middleware mutando el `Response` de `next()`, no dentro de cada ruta; sin hot-reload (cambios requieren restart del dev server).

## Notas de verificación

- Comprobar R20–R27 contra seed en postgres: login→me→refresh→logout; unlocked; verify con token; forgot→reset con auto-login.
- `GET /api/users/me` sin credenciales → `{ user: null }`.
- `password`/`apiKey` nunca en respuestas (ni con `select[password]=true`).
- Colección sin `auth` (ej. `posts`) → 404 en las rutas de auth.