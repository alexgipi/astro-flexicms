# Plan Authentication — FlexiCMS

Análisis de la implementación actual frente al contrato (`spec.md`).

- **Última actualización:** 2026-09-17
- **Estado: 0% implementado** — no existe soporte de auth en el código actual.

## Estado actual (implementado)

Nada. Los requisitos R20–R27 de `../rest-api/spec.md` siguen bloqueados:
- `Collection` no tiene `auth` (`src/lib/flexi/types.ts`).
- `FlexiCmsConfig` no tiene `secret`, `serverURL`, `csrf` ni `cors`.
- No hay campos `email`/`password` inyectados, hash ni bloqueo de intentos.
- No hay JWT, cookies HTTP-only, API keys ni sesiones.
- No hay middleware de request (`src/middleware.ts` no existe); Astro expone `locals` en su lugar de `req.user`.
- No hay capa de email (`docs/email` no existe) ni transporte configurable.

## Brechas frente al contrato

| # | Brecha | Requisito | Prerrequisito |
|---|--------|-----------|---------------|
| G1 | No existe `auth` en `Collection` ni base config de auth/secret | A1–A3 | — |
| G2 | Sin validación ni normalización de campos inyectados | A4, A5 | G1 (tipos) |
| G3 | Sin hash de contraseñas ni bloqueo por intentos | B2, B4, C1 | `bcryptjs` |
| G4 | Sin emisión/validación de JWT ni token data | C2, E1–E2 | `jose` |
| G5 | Sin cookies HTTP-only, CSRF ni API keys | C3, C4 | G1 (base config) |
| G6 | Sin `locals.user` en requests | C5, C6 | middleware + G4/G5 |
| G7 | Sin rutas de auth (R20–R27) | D1–D9 | G3, G4, G6 |
| G8 | Sin sesiones (`useSessions`) | G1–G3 | G7 + tabla interna |
| G9 | Sin contrato de emails (verify/forgot) | F1–F4 | G7 + transporte plugable |

## Enfoque de implementación (por capas)

1. **Capa config** — Tipos en `src/lib/flexi/types.ts`: `CollectionAuthConfig` (`tokenExpiration`, `verify`, `maxLoginAttempts`, `lockTime`, `cookies`, `depth`, `disableLocalStrategy`, `loginWithUsername`, `removeTokenFromResponses`, `strategies`, `useAPIKey`, `useSessions`, `forgotPassword`), `Collection.auth`, `CollectionField.saveToJWT`, y en `FlexiCmsConfig`: `secret`, `serverURL`, `csrf`, `cors`, `sendEmail`. Validación en `src/lib/flexi/config-helpers.ts` (A4). Normalización `resolveAuthFields` en `src/lib/auth/fields.ts` que inyecta B1–B5 en `collection.fields` en runtime (A5).
2. **Capa credenciales** — `src/lib/auth/password.ts`: `hashPassword`/`verifyPassword` con `bcryptjs`; gestión de `loginAttempts`/`lockUntil`. Aplicar hash automático en create/update de usuarios y ocultar `password`/`apiKey`/=` de las respuestas (B7).
3. **Capa tokens** — `src/lib/auth/jwt.ts` con `jose` (HS256): procesado del secret (SHA-256 → hex → primeros 32 chars), `signToken`/`verifyToken`, claims `{ id, email, collection, iat, exp }` + `saveToJWT`. Recolección de token data en `src/lib/auth/token-data.ts` (E1–E2).
4. **Capa request** — `src/middleware.ts`: para rutas de colecciones con auth, resolver `locals.user`/`locals.strategy` desde cookie (`src/lib/auth/cookies.ts`, `flexicms-token`), cabecera `Authorization: JWT <token>`, o API key (`src/lib/auth/api-keys.ts`, hash + índice + cabecera `<slug> API-Key <key>`). Las estrategias custom (`auth.strategies`) se ejecutan en orden tras las built-in; sus `responseHeaders` se aplican mutando el `Response` devuelto por `next()` en el middleware. Chequeo CSRF (`csrf[]` + Origin) para autenticación por cookie.
5. **Capa operaciones** — rutas `src/pages/api/[col]/login.ts`, `logout.ts`, `unlock.ts`, `refresh-token.ts`, `me.ts`, `forgot-password.ts`, `reset-password.ts`, `verify/[token].ts`; cada una valida `collection.auth` → 404 si no (D9) y responde con los contratos de `docs/rest-api/overview.mdx`. Errores: 400/401/403/423 según D1–D8.
6. **Capa sesiones** — `src/lib/auth/sessions.ts` + tabla interna `flexicms_sessions` creada en `ensureSchema` (adaptando `src/lib/collections.ts`); claim `sid` y validación por sesión cuando `useSessions` (G1–G3).
7. **Capa emails** — transporte `sendEmail` plugable (default console); templates de `verify` y `forgotPassword` con `generateEmailHTML`/`generateEmailSubject` (F1–F4).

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