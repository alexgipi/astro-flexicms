# Plan Authentication — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`).

- **Última actualización:** 2026-09-19
- **Estado:** 100% implementado — autenticación REST, middleware, sesiones, emails y operaciones R20–R27 están implementados y verificados.

## Estado actual (implementado)

- `Collection.auth` y las opciones globales de autenticación están tipadas y validadas.
- Los campos auth se resuelven en runtime; password, API keys y tokens se protegen en las respuestas.
- JWT, cookies HTTP-only, API keys, CSRF, middleware y estrategias custom están implementados.
- Las operaciones REST de login, logout, unlock, refresh, me, verify, forgot-password y reset-password están implementadas.
- Las sesiones y el transporte de email configurable están implementados.
- Las limitaciones de access granular y Local API se documentan en sus specs correspondientes.

## Estado frente al contrato

Las brechas G1–G9 están resueltas. La implementación de autenticación está verificada mediante typecheck, build y pruebas runtime del flujo completo. Las futuras extensiones, como Local API o access granular, se mantienen en sus specs específicas.

## Enfoque de implementación (por capas)

1. **Capa config** — Tipos en `src/lib/flexi/types.ts`: `CollectionAuthConfig` (`tokenExpiration`, `verify`, `maxLoginAttempts`, `lockTime`, `cookies`, `depth`, `disableLocalStrategy`, `loginWithUsername`, `removeTokenFromResponses`, `strategies`, `useAPIKey`, `useSessions`, `forgotPassword`), `Collection.auth`, `CollectionField.saveToJWT`, y en `FlexiCmsConfig`: `secret`, `serverURL`, `csrf`, `cors`, `email`. Validación en `src/lib/flexi/config-helpers.ts` (A4). Normalización `resolveAuthFields` en `src/lib/auth/fields.ts` que inyecta B1–B5 en `collection.fields` en runtime (A5).
2. **Capa credenciales** — `src/lib/auth/password.ts`: `hashPassword`/`verifyPassword` con `bcryptjs`; gestión de `loginAttempts`/`lockUntil`. Aplicar hash automático en create/update de usuarios y ocultar `password`/`apiKey`/=` de las respuestas (B7).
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